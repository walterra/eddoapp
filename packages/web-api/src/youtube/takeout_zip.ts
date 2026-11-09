import { createProjectedParser } from '@eddo/core-shared/validation/projected_parser';
import { arr, obj, str } from '@eddo/core-shared/validation/schema_parser';
import { parse } from 'csv-parse/sync';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { gzipSync } from 'node:zlib';
import { openPromise, type Entry, type ZipFile } from 'yauzl';

import { YoutubeImportError, type YoutubeImportData } from './import_types';
import { createHtmlHistoryParser } from './takeout_html';

const HISTORY_PATH = 'Takeout/YouTube and YouTube Music/history/watch-history.html';
const CHANNEL_PATH = 'Takeout/YouTube and YouTube Music/channels/channel.csv';
const ownerParser = createProjectedParser(arr(obj({ 'Channel ID': str() })));
const MAX_HISTORY_BYTES = 16_000_000;
interface ZipEntries {
  history: Entry;
  channel: Entry;
}

/** Locates only the required entries; never opens uploaded video payloads. */
async function requiredEntries(zip: ZipFile): Promise<ZipEntries> {
  let history: Entry | undefined;
  let channel: Entry | undefined;
  let count = 0;
  for await (const entry of zip.eachEntry()) {
    if (++count > 10_000) throw new YoutubeImportError('Archive exceeds entry limit');
    if (entry.fileName === HISTORY_PATH) {
      if (history) throw new YoutubeImportError('Duplicate watch-history entry');
      history = entry;
    }
    if (entry.fileName === CHANNEL_PATH) {
      if (channel) throw new YoutubeImportError('Duplicate channel identity entry');
      channel = entry;
    }
  }
  if (!history || !channel)
    throw new YoutubeImportError('ZIP must contain watch-history.html and channels/channel.csv');
  return { history, channel };
}

/** Reads a single entry with both declared and observed decompression limits. */
async function readEntry(zip: ZipFile, entry: Entry, maximum: number): Promise<Buffer> {
  if (entry.uncompressedSize > maximum || entry.isEncrypted())
    throw new YoutubeImportError('Unsupported ZIP entry size or encryption');
  const stream = await zip.openReadStreamPromise(entry);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      if (!Buffer.isBuffer(chunk)) throw new YoutubeImportError('Invalid ZIP byte stream');
      size += chunk.byteLength;
      if (size > maximum) throw new YoutubeImportError('Decompressed entry exceeds limit');
      chunks.push(Uint8Array.from(chunk));
    }
  } finally {
    stream.destroy();
  }
  return Buffer.concat(chunks);
}

/** Checks the explicitly selected channel against all owner rows in the export. */
function verifyOwner(csv: string, ownerChannelId: string): void {
  const rows: unknown = parse(csv, { columns: true, skip_empty_lines: true, bom: true });
  const owners = ownerParser.parse(rows);
  if (owners.length !== 1 || owners[0]['Channel ID'] !== ownerChannelId) {
    throw new YoutubeImportError('Export channel does not match the selected personal channel');
  }
}

/** Reads bounded HTML and retains the exact source as a compressed backup attachment. */
export async function readYoutubeTakeoutZip(
  path: string,
  ownerChannelId: string,
): Promise<YoutubeImportData> {
  if (!/^UC[\w-]{22}$/.test(ownerChannelId))
    throw new YoutubeImportError('Invalid owner channel ID');
  const zip = await openPromise(path, {
    lazyEntries: true,
    autoClose: false,
    validateEntrySizes: true,
  });
  try {
    const entries = await requiredEntries(zip);
    verifyOwner((await readEntry(zip, entries.channel, 64_000)).toString('utf8'), ownerChannelId);
    const raw = await readEntry(zip, entries.history, MAX_HISTORY_BYTES);
    const parser = createHtmlHistoryParser();
    const decoder = new StringDecoder('utf8');
    for (let offset = 0; offset < raw.length; offset += 65_536) {
      parser.write(decoder.write(Uint8Array.from(raw.subarray(offset, offset + 65_536))));
    }
    parser.write(decoder.end());
    const result = parser.finish();
    const hash = createHash('sha256').update(Uint8Array.from(raw)).digest('hex');
    return {
      events: result.events,
      source: {
        _id: `youtube-history-source:${hash}`,
        version: 'youtube_history_source_alpha1',
        ownerChannelId,
        archiveName: basename(path),
        entryPath: HISTORY_PATH,
        sha256: hash,
        records: result.records,
        skipped: result.skipped,
        _attachments: {
          'watch-history.html.gz': {
            content_type: 'application/gzip',
            data: gzipSync(Uint8Array.from(raw)).toString('base64'),
          },
        },
      },
    };
  } finally {
    zip.close();
  }
}
