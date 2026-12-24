import { createWriteStream } from 'node:fs';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { openPromise, type Entry, type ZipFile } from 'yauzl';

import { YoutubeImportError } from './import_types';
import { PORTABILITY_HISTORY_PATH, summarizePortabilityActivity } from './portability_preview';

const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

/** Restricts downloads to Google Cloud Storage without forwarding OAuth credentials. */
export function googleArchiveUrl(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !(url.hostname === 'storage.googleapis.com' || url.hostname.endsWith('.storage.googleapis.com'))
  )
    throw new YoutubeImportError('Unexpected Google archive download host');
  return url;
}

/** Downloads a bounded archive to a private file and publishes it after completion. */
export async function downloadGoogleArchive(value: string, destination: string): Promise<void> {
  const url = googleArchiveUrl(value);
  const temporary = await mkdtemp(join(dirname(destination), '.download-'));
  const partial = join(temporary, 'archive');
  try {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(120_000) });
    if (!response.ok || !response.body)
      throw new YoutubeImportError('Google archive download failed');
    let bytes = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        if (bytes > MAX_ARCHIVE_BYTES)
          return done(new YoutubeImportError('Google archive exceeds 64 MiB'));
        done(null, chunk);
      },
    });
    const reader = response.body.getReader();
    async function* chunks(): AsyncGenerator<Uint8Array> {
      try {
        for (;;) {
          const result = await reader.read();
          if (result.done) return;
          yield result.value;
        }
      } finally {
        await reader.cancel();
        reader.releaseLock();
      }
    }
    await pipeline(Readable.from(chunks()), limit, createWriteStream(partial, { mode: 0o600 }));
    await rename(partial, destination);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

interface ArchivePreview {
  format: 'portability' | 'takeout' | 'unsupported';
  activity?: ReturnType<typeof summarizePortabilityActivity>;
  entries: number;
  watchHistoryHtml: number;
  watchHistoryJson: number;
  takeoutChannelCsv: boolean;
}

/** Reads bounded activity JSON without extracting files. */
async function readActivityText(zip: ZipFile, entry: Entry): Promise<string> {
  const maximum = 16_000_000;
  if (entry.uncompressedSize > maximum || entry.isEncrypted()) {
    throw new YoutubeImportError('Unsupported Google activity entry size or encryption');
  }
  const stream = await zip.openReadStreamPromise(entry);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream) {
    if (!Buffer.isBuffer(chunk)) throw new YoutubeImportError('Invalid activity byte stream');
    size += chunk.byteLength;
    if (size > maximum) throw new YoutubeImportError('Google activity exceeds preview limit');
    chunks.push(Uint8Array.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Reads exactly one activity entry from a downloaded export. */
export async function readPortabilityActivity(path: string): Promise<string> {
  const zip = await openPromise(path, { lazyEntries: true, autoClose: false });
  try {
    let activity: Entry | undefined;
    let entries = 0;
    for await (const entry of zip.eachEntry()) {
      if (++entries > 10_000) throw new YoutubeImportError('Archive exceeds entry limit');
      if (entry.fileName !== PORTABILITY_HISTORY_PATH) continue;
      if (activity) throw new YoutubeImportError('Duplicate Google activity entry');
      activity = entry;
    }
    if (!activity) throw new YoutubeImportError('Google activity entry not found');
    return await readActivityText(zip, activity);
  } finally {
    zip.close();
  }
}

async function inspectEntry(zip: ZipFile, entry: Entry, preview: ArchivePreview): Promise<void> {
  const { fileName } = entry;
  if (fileName === PORTABILITY_HISTORY_PATH) {
    if (preview.activity) throw new YoutubeImportError('Duplicate Google activity entry');
    preview.activity = summarizePortabilityActivity(await readActivityText(zip, entry));
  }
  if (/(^|\/)watch-history\.html$/i.test(fileName)) preview.watchHistoryHtml++;
  if (/(^|\/)watch-history\.json$/i.test(fileName)) preview.watchHistoryJson++;
  if (fileName === 'Takeout/YouTube and YouTube Music/channels/channel.csv')
    preview.takeoutChannelCsv = true;
}

/** Summarizes supported ZIP formats without logging private records. */
export async function previewArchive(path: string): Promise<ArchivePreview> {
  const zip = await openPromise(path, { lazyEntries: true, autoClose: false });
  const preview: ArchivePreview = {
    format: 'unsupported',
    entries: 0,
    watchHistoryHtml: 0,
    watchHistoryJson: 0,
    takeoutChannelCsv: false,
  };
  try {
    for await (const entry of zip.eachEntry()) {
      if (++preview.entries > 10_000) throw new YoutubeImportError('Archive exceeds entry limit');
      await inspectEntry(zip, entry, preview);
    }
    if (preview.activity) preview.format = 'portability';
    else if (preview.watchHistoryHtml || preview.watchHistoryJson) preview.format = 'takeout';
    return preview;
  } finally {
    zip.close();
  }
}
