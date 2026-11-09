import { createHash } from 'node:crypto';

import type { YoutubeHistorySource, YoutubeImportEvent } from './import_types';

export const TEST_CHANNEL_ID = 'UCabcdefghijklmnopqrstuv';

/** Builds a synthetic watch event without reading private history. */
export function testWatchEvent(
  videoId = 'abcdefghijk',
  watchedAt = '2026-11-08T12:00:00.000Z',
): YoutubeImportEvent {
  const hash = createHash('sha256').update(`${videoId}\n${watchedAt}`).digest('hex');
  return {
    eventId: `youtube-watch:${hash}`,
    externalId: `youtube:${videoId}`,
    videoId,
    title: 'Example video',
    url: `https://www.youtube.com/watch?v=${videoId}`,
    watchedAt,
    channel: 'Example creator',
    channelUrl: `https://www.youtube.com/channel/${TEST_CHANNEL_ID}`,
  };
}

/** Builds bounded source provenance for pure import tests. */
export function testHistorySource(): YoutubeHistorySource {
  return {
    _id: 'youtube-history-source:test',
    version: 'youtube_history_source_alpha1',
    ownerChannelId: TEST_CHANNEL_ID,
    archiveName: 'test.zip',
    entryPath: 'history/watch-history.html',
    sha256: 'test',
    skipped: 0,
    records: 1,
    _attachments: {},
  };
}

/** Produces one English Takeout cell with entity-encoded title text. */
export function testHistoryCell(timestamp = 'Nov 8, 2026, 1:00:00 PM CET'): string {
  return `<div class="outer-cell"><div class="content-cell mdl-cell--6-col">Watched&nbsp;<a href="https://www.youtube.com/watch?v=abcdefghijk">Example &amp; video</a><br><a href="https://www.youtube.com/channel/${TEST_CHANNEL_ID}">Example creator</a><br>${timestamp}<br></div><div class="content-cell mdl-cell--6-col mdl-typography--text-right"></div></div>`;
}
