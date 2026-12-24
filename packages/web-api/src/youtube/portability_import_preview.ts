import { createHash } from 'node:crypto';

import { YoutubeImportError } from './import_types';
import { parseYoutubeTakeout, type YoutubeWatchEvent } from './takeout';

/** Parses only linked watch records from the mixed activity export. */
export function readPortabilityWatches(text: string): YoutubeWatchEvent[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new YoutubeImportError('Invalid Google activity JSON');
  }
  if (!Array.isArray(data)) throw new YoutubeImportError('Expected a Google activity list');
  return parseYoutubeTakeout(data.filter(isWatchRecord)).events;
}

function isWatchRecord(value: unknown): boolean {
  if (!value || typeof value !== 'object' || !('title' in value)) return false;
  return typeof value.title === 'string' && value.title.startsWith('Watched ');
}

/** Finds the possible legacy Takeout equivalent, which only stored whole seconds. */
export function wholeSecondEventId(event: YoutubeWatchEvent): string {
  const timestamp = Math.floor(Date.parse(event.watchedAt) / 1000) * 1000;
  const canonical = new Date(timestamp).toISOString();
  const hash = createHash('sha256').update(`${event.videoId}\n${canonical}`).digest('hex');
  return `youtube-watch:${hash}`;
}
