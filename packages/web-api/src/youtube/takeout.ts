import { createHash } from 'node:crypto';

export interface YoutubeWatchEvent {
  eventId: string;
  externalId: string;
  videoId: string;
  title: string;
  url: string;
  watchedAt: string;
  channel?: string;
}

export interface YoutubeTakeoutResult {
  events: YoutubeWatchEvent[];
  skipped: number;
  duplicates: number;
}

type JsonRecord = Record<string, unknown>;

/** Returns a record for non-array JSON objects. */
function asRecord(value: unknown): JsonRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined;
}

/** Selects a video ID only from supported YouTube URL routes. */
function videoIdFromUrl(url: URL): string | null | undefined {
  if (url.hostname === 'youtu.be') return url.pathname.slice(1);
  const hosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'];
  if (!hosts.includes(url.hostname) || url.pathname !== '/watch') return undefined;
  return url.searchParams.get('v');
}

/** Extracts video IDs from supported public YouTube URLs. */
export function extractYoutubeVideoId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return undefined;
    const videoId = videoIdFromUrl(url);
    return videoId && /^[\w-]{11}$/.test(videoId) ? videoId : undefined;
  } catch {
    return undefined;
  }
}

/** Normalizes a Takeout watch record without treating search activity as playback. */
function parseWatchEvent(value: unknown): YoutubeWatchEvent | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const videoId = extractYoutubeVideoId(record.titleUrl);
  if (!videoId || typeof record.time !== 'string' || typeof record.title !== 'string') {
    return undefined;
  }
  const timestamp = Date.parse(record.time);
  if (!Number.isFinite(timestamp)) return undefined;
  const watchedAt = new Date(timestamp).toISOString();
  const channelRecord = Array.isArray(record.subtitles) ? asRecord(record.subtitles[0]) : undefined;
  const channel = typeof channelRecord?.name === 'string' ? channelRecord.name : undefined;
  const eventHash = createHash('sha256').update(`${videoId}\n${watchedAt}`).digest('hex');
  return {
    eventId: `youtube-watch:${eventHash}`,
    externalId: `youtube:${videoId}`,
    videoId,
    title: record.title.replace(/^Watched\s+/, ''),
    url: `https://www.youtube.com/watch?v=${videoId}`,
    watchedAt,
    ...(channel ? { channel } : {}),
  };
}

/** Parses Takeout JSON and deduplicates exact watch events while preserving rewatches. */
export function parseYoutubeTakeout(input: unknown): YoutubeTakeoutResult {
  if (!Array.isArray(input)) throw new Error('YouTube history must be a JSON array');
  const result: YoutubeTakeoutResult = { events: [], skipped: 0, duplicates: 0 };
  const seen = new Set<string>();
  for (const value of input) {
    const event = parseWatchEvent(value);
    if (!event) {
      result.skipped++;
    } else if (seen.has(event.eventId)) {
      result.duplicates++;
    } else {
      seen.add(event.eventId);
      result.events.push(event);
    }
  }
  return result;
}
