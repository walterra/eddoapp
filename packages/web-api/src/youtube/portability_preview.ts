import { YoutubeImportError } from './import_types';

export const PORTABILITY_HISTORY_PATH = 'Portability/My Activity/YouTube/MyActivity.json';

interface ActivitySummary {
  records: number;
  watchEvents: number;
  latestWatch: string | null;
}

function isWatchUrl(value: string): boolean {
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:') return false;
  if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) return false;
  return url.pathname === '/watch' && /^[\w-]{11}$/.test(url.searchParams.get('v') ?? '');
}

/** Returns the timestamp of a linked YouTube watch record. */
function watchTimestamp(value: unknown): number | undefined {
  if (!value || typeof value !== 'object') return;
  const { title, titleUrl, time } = value as Record<string, unknown>;
  if (typeof title !== 'string' || !title.startsWith('Watched ')) return;
  if (typeof titleUrl !== 'string' || typeof time !== 'string') return;
  if (!isWatchUrl(titleUrl)) return;
  const timestamp = Date.parse(time);
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

/** Summarizes activity without returning titles, URLs, or raw records. */
export function summarizePortabilityActivity(text: string): ActivitySummary {
  let records: unknown;
  try {
    records = JSON.parse(text);
  } catch {
    throw new YoutubeImportError('Invalid Google activity JSON');
  }
  if (!Array.isArray(records)) throw new YoutubeImportError('Expected a Google activity list');
  let watchEvents = 0;
  let latest = -Infinity;
  for (const record of records) {
    const timestamp = watchTimestamp(record);
    if (timestamp === undefined) continue;
    watchEvents++;
    latest = Math.max(latest, timestamp);
  }
  return {
    records: records.length,
    watchEvents,
    latestWatch: watchEvents ? new Date(latest).toISOString() : null,
  };
}
