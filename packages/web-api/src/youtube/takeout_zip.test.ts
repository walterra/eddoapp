import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZipFile as ReaderZipFile } from 'yauzl';
import { ZipFile } from 'yazl';

import { TEST_CHANNEL_ID, testHistoryCell } from './import_test_fixtures';
import { readYoutubeTakeoutZip } from './takeout_zip';

const folders: string[] = [];
const root = 'Takeout/YouTube and YouTube Music/';
interface ZipFixtureOptions {
  history?: string;
  owner?: string;
  omitChannel?: boolean;
  duplicateHistory?: boolean;
}

async function fixture(options: ZipFixtureOptions = {}): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'eddo-youtube-test-'));
  folders.push(folder);
  const path = join(folder, 'test.zip');
  const zip = new ZipFile();
  zip.addBuffer(
    Buffer.from(options.history ?? testHistoryCell()),
    `${root}history/watch-history.html`,
  );
  if (options.duplicateHistory)
    zip.addBuffer(Buffer.from(testHistoryCell()), `${root}history/watch-history.html`);
  if (!options.omitChannel)
    zip.addBuffer(
      Buffer.from(
        `Channel ID,Channel Title (Original)\n${options.owner ?? TEST_CHANNEL_ID},"Example, owner"\n\n`,
      ),
      `${root}channels/channel.csv`,
    );
  zip.addBuffer(Buffer.alloc(1024), `${root}videos/not-read.mp4`);
  const written = pipeline(zip.outputStream, createWriteStream(path));
  zip.end();
  await written;
  return path;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

describe('bounded Takeout ZIP import', () => {
  it('opens only identity/history entries and retains the exact compressed source', async () => {
    const spy = vi.spyOn(ReaderZipFile.prototype, 'openReadStreamPromise');
    const path = await fixture();
    const data = await readYoutubeTakeoutZip(path, TEST_CHANNEL_ID);
    expect(data.events).toHaveLength(1);
    expect(data.source).toMatchObject({
      archiveName: 'test.zip',
      records: 1,
      ownerChannelId: TEST_CHANNEL_ID,
    });
    expect(spy.mock.calls.map(([entry]) => entry.fileName)).toEqual([
      `${root}channels/channel.csv`,
      `${root}history/watch-history.html`,
    ]);
    const compressed = data.source._attachments['watch-history.html.gz'].data;
    expect(gunzipSync(Uint8Array.from(Buffer.from(compressed, 'base64'))).toString('utf8')).toBe(
      testHistoryCell(),
    );
    expect(data.source._id).toMatch(/^youtube-history-source:[a-f0-9]{64}$/);
  });

  it('refuses a mismatched personal channel before reading history', async () => {
    const spy = vi.spyOn(ReaderZipFile.prototype, 'openReadStreamPromise');
    await expect(
      readYoutubeTakeoutZip(await fixture({ owner: 'UCzyxwvutsrqponmlkjihgfe' }), TEST_CHANNEL_ID),
    ).rejects.toThrow('channel does not match');
    expect(spy.mock.calls).toHaveLength(1);
  });

  it('rejects missing identity and duplicate history entries', async () => {
    await expect(
      readYoutubeTakeoutZip(await fixture({ omitChannel: true }), TEST_CHANNEL_ID),
    ).rejects.toThrow('must contain');
    await expect(
      readYoutubeTakeoutZip(await fixture({ duplicateHistory: true }), TEST_CHANNEL_ID),
    ).rejects.toThrow('Duplicate watch-history');
  });

  it('rejects oversized history from ZIP metadata before decompression', async () => {
    const spy = vi.spyOn(ReaderZipFile.prototype, 'openReadStreamPromise');
    await expect(
      readYoutubeTakeoutZip(await fixture({ history: 'x'.repeat(16_000_001) }), TEST_CHANNEL_ID),
    ).rejects.toThrow('entry size');
    expect(spy.mock.calls).toHaveLength(1);
  });

  it('rejects malformed channel IDs without opening archives', async () => {
    await expect(readYoutubeTakeoutZip('/does-not-exist.zip', 'invalid')).rejects.toThrow(
      'Invalid owner channel',
    );
  });
});
