import { createWriteStream } from 'node:fs';
import { mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { openPromise } from 'yauzl';

import { YoutubeImportError } from './import_types';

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
  entries: number;
  watchHistoryHtml: number;
  watchHistoryJson: number;
  takeoutChannelCsv: boolean;
}

/** Inspects ZIP entry names without extracting data or logging filenames. */
export async function previewArchive(path: string): Promise<ArchivePreview> {
  const zip = await openPromise(path, { lazyEntries: true, autoClose: false });
  const preview = {
    entries: 0,
    watchHistoryHtml: 0,
    watchHistoryJson: 0,
    takeoutChannelCsv: false,
  };
  try {
    for await (const { fileName } of zip.eachEntry()) {
      if (++preview.entries > 10_000) throw new YoutubeImportError('Archive exceeds entry limit');
      if (/(^|\/)watch-history\.html$/i.test(fileName)) preview.watchHistoryHtml++;
      if (/(^|\/)watch-history\.json$/i.test(fileName)) preview.watchHistoryJson++;
      if (fileName === 'Takeout/YouTube and YouTube Music/channels/channel.csv')
        preview.takeoutChannelCsv = true;
    }
    return preview;
  } finally {
    zip.close();
  }
}
