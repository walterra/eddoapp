import { Parser } from 'htmlparser2';
import { createHash } from 'node:crypto';

import { YoutubeImportError, type YoutubeImportEvent } from './import_types';
import { extractYoutubeVideoId } from './takeout';

interface HistoryLink {
  url: string;
  text: string;
}
interface HistoryCell {
  depth: number;
  text: string;
  links: HistoryLink[];
  anchor?: HistoryLink;
}
export interface HtmlHistoryParser {
  write(text: string): void;
  finish(): HtmlHistoryResult;
}
export interface HtmlHistoryResult {
  events: YoutubeImportEvent[];
  skipped: number;
  records: number;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const OFFSETS: Record<string, number> = { CET: 60, CEST: 120, UTC: 0, GMT: 0 };

/** Converts explicit Takeout timezone labels without applying the machine's local timezone. */
export function parseTakeoutTimestamp(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  const match =
    /^([A-Za-z]{3}) (\d{1,2}), (\d{4}), (\d{1,2}):(\d{2}):(\d{2}) (AM|PM) (CET|CEST|UTC|GMT)$/.exec(
      normalized,
    );
  if (!match) throw new YoutubeImportError('Unsupported Takeout timestamp; import aborted');
  const [, month, day, year, hour, minute, second, period, zone] = match;
  const hourValue = Number(hour);
  if (hourValue < 1 || hourValue > 12) throw new YoutubeImportError('Invalid Takeout timestamp');
  const hours = (hourValue % 12) + (period === 'PM' ? 12 : 0);
  const date = new Date(
    Date.UTC(
      Number(year),
      MONTHS.indexOf(month),
      Number(day),
      hours,
      Number(minute),
      Number(second),
    ),
  );
  if (
    date.getUTCMonth() !== MONTHS.indexOf(month) ||
    date.getUTCDate() !== Number(day) ||
    Number(minute) > 59 ||
    Number(second) > 59
  ) {
    throw new YoutubeImportError('Invalid Takeout timestamp');
  }
  return new Date(date.getTime() - OFFSETS[zone] * 60_000).toISOString();
}

/** Converts one watched-video cell, excluding searches, posts, ads, and external visits. */
function parseCell(cell: HistoryCell): YoutubeImportEvent | undefined {
  if (!/^Watched\s/.test(cell.text)) return undefined;
  const videoLinks = cell.links.filter((link) => extractYoutubeVideoId(link.url));
  if (videoLinks.length === 0) return undefined;
  if (videoLinks.length !== 1) throw new YoutubeImportError('Ambiguous watch record');
  const video = videoLinks[0];
  const videoId = extractYoutubeVideoId(video.url)!;
  const timestamp = cell.text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .at(-1)!;
  const watchedAt = parseTakeoutTimestamp(timestamp);
  const channel = cell.links.find((link) =>
    /^https:\/\/www\.youtube\.com\/(channel\/|@)/.test(link.url),
  );
  const hash = createHash('sha256').update(`${videoId}\n${watchedAt}`).digest('hex');
  return {
    eventId: `youtube-watch:${hash}`,
    externalId: `youtube:${videoId}`,
    videoId,
    title: video.text.trim() || 'Untitled YouTube video',
    url: `https://www.youtube.com/watch?v=${videoId}`,
    watchedAt,
    ...(channel ? { channel: channel.text.trim(), channelUrl: channel.url } : {}),
  };
}

/** Identifies the activity cell without selecting creator links from other page sections. */
function isActivityCell(name: string, attributes: Record<string, string>): boolean {
  const classes = (attributes.class ?? '').split(/\s+/);
  return (
    name === 'div' &&
    classes.includes('content-cell') &&
    classes.includes('mdl-cell--6-col') &&
    !classes.includes('mdl-typography--text-right')
  );
}

/** Starts or extends a bounded activity cell. */
function openCell(
  name: string,
  attributes: Record<string, string>,
  current?: HistoryCell,
): HistoryCell | undefined {
  let cell = current;
  if (name === 'div' && cell) cell.depth++;
  else if (isActivityCell(name, attributes)) cell = { depth: 1, text: '', links: [] };
  if (!cell) return undefined;
  if (name === 'br') cell.text += '\n';
  if (name === 'a') {
    cell.anchor = { url: attributes.href ?? '', text: '' };
    cell.links.push(cell.anchor);
  }
  return cell;
}

/** Parses bounded history cells incrementally without constructing a full-page DOM. */
export function createHtmlHistoryParser(): HtmlHistoryParser {
  const result: HtmlHistoryResult = { events: [], skipped: 0, records: 0 };
  let cell: HistoryCell | undefined;
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        cell = openCell(name, attributes, cell);
      },
      ontext(text) {
        if (!cell) return;
        cell.text += text;
        if (cell.anchor) cell.anchor.text += text;
        if (cell.text.length > 100_000)
          throw new YoutubeImportError('History record exceeds size limit');
      },
      onclosetag(name) {
        if (!cell) return;
        if (name === 'a') cell.anchor = undefined;
        if (name !== 'div' || --cell.depth !== 0) return;
        result.records++;
        if (result.records > 100_000)
          throw new YoutubeImportError('History exceeds 100,000 records');
        const event = parseCell(cell);
        if (event) result.events.push(event);
        else result.skipped++;
        cell = undefined;
      },
    },
    { decodeEntities: true },
  );
  return {
    write: (text) => {
      parser.write(text);
    },
    finish() {
      parser.end();
      if (result.records === 0) throw new YoutubeImportError('No supported history records found');
      return result;
    },
  };
}
