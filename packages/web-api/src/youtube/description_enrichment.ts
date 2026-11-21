import type { TodoAlpha4 } from '@eddo/core-shared';
import { createProjectedParser } from '@eddo/core-shared/validation/projected_parser';
import { num, obj, opt, str } from '@eddo/core-shared/validation/schema_parser';
import { createHash } from 'node:crypto';

import { YoutubeImportError } from './import_types';
import { extractYoutubeVideoId } from './takeout';

export const ENRICHMENT_VERSION = 'description-chapters-v1';
export const REQUEST_TOKEN_RESERVATION = 4000;
export const ARCHIVE_DESCRIPTION =
  'YouTube watch-history archive. Metadata only; no transcript or generated summary.\n\nA watch event does not establish full-video completion or viewing duration.';

export interface YoutubeDescriptionCapture {
  _id: string;
  _rev?: string;
  version: 'youtube_video_capture_alpha1';
  videoId: string;
  sourceUrl: string;
  fetchedAt: string;
  extractionVersion: string;
  targetSelector: string;
  rawMarkdown: string;
  markdown: string;
  partial: boolean;
  reportedTokens?: number;
}
export interface DescriptionCaptureOptions {
  targetSelector?: string;
  outputLimit?: number;
}
export interface DescriptionApplication {
  status: 'completed' | 'partial' | 'skipped-edited' | 'unchanged';
  todo?: TodoAlpha4;
}
const responseParser = createProjectedParser(
  obj({
    code: num(),
    data: obj({
      url: opt(str()),
      content: str({ minLength: 1 }),
      usage: opt(
        obj({
          tokens: opt(num({ minimum: 0 })),
          scaledTokens: opt(num({ minimum: 0 })),
          outputTokens: opt(num({ minimum: 0 })),
        }),
      ),
    }),
  }),
);

/** Removes noisy redirect credentials while retaining only safe publisher link destinations. */
export function cleanPublisherMarkdown(markdown: string): string {
  const rewritten = markdown.replace(/https:\/\/www\.youtube\.com\/redirect\?[^\s)]+/g, (value) => {
    try {
      const url = new URL(new URL(value).searchParams.get('q') ?? '');
      return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password
        ? url.href
        : '#';
    } catch {
      return '#';
    }
  });
  return rewritten.replace(/\n\nHow this was made\n[\s\S]*$/, '').trim();
}

type ReaderUsage = ReturnType<typeof responseParser.parse>['data']['usage'];
interface CaptureUsage {
  partial: boolean;
  reportedTokens?: number;
}

/** Separates charged usage from output length and marks potentially truncated responses. */
function captureUsage(usage: ReaderUsage, outputLimit = 2000): CaptureUsage {
  return {
    partial: (usage?.outputTokens ?? outputLimit) >= outputLimit,
    reportedTokens: usage?.tokens ?? usage?.scaledTokens,
  };
}

/** Accepts a targeted publisher-description response, never a full-page fallback. */
export function parseDescriptionCapture(
  input: unknown,
  videoId: string,
  fetchedAt: string,
  options: DescriptionCaptureOptions = {},
): YoutubeDescriptionCapture {
  const parsed = responseParser.parse(input);
  if (parsed.code !== 200) throw new YoutubeImportError('Jina extraction failed');
  if (parsed.data.url && extractYoutubeVideoId(parsed.data.url) !== videoId)
    throw new YoutubeImportError('Jina returned a different source video');
  const rawMarkdown = parsed.data.content;
  if (/sign in to confirm|you.re not a bot|^##? (?:\d+ )?comments\b/im.test(rawMarkdown))
    throw new YoutubeImportError('Jina returned blocked or non-publisher content');
  const markdown = cleanPublisherMarkdown(rawMarkdown);
  if (markdown.length < 40) throw new YoutubeImportError('Publisher description unavailable');
  const targetSelector =
    options.targetSelector ?? 'ytd-watch-metadata #description-inline-expander';
  const hash = createHash('sha256')
    .update(`${ENRICHMENT_VERSION}\n${targetSelector}\n${videoId}\n${rawMarkdown}`)
    .digest('hex');
  return {
    _id: `youtube-video-capture:${hash}`,
    version: 'youtube_video_capture_alpha1',
    videoId,
    sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
    fetchedAt,
    extractionVersion: ENRICHMENT_VERSION,
    targetSelector,
    rawMarkdown,
    markdown,
    ...captureUsage(parsed.data.usage, options.outputLimit),
  };
}

/** Applies publisher text only to untouched import descriptions, preserving all user edits. */
export function applyDescriptionCapture(
  todo: TodoAlpha4,
  capture: YoutubeDescriptionCapture,
): DescriptionApplication {
  if (
    todo.externalId !== `youtube:${capture.videoId}` ||
    todo.metadata?.['youtube:videoId'] !== capture.videoId
  )
    throw new YoutubeImportError('Todo/capture identity mismatch');
  if (todo.metadata?.['youtube:enrichmentCaptureId'] === capture._id)
    return { status: 'unchanged' };
  if (todo.description !== ARCHIVE_DESCRIPTION) return { status: 'skipped-edited' };
  const status = capture.partial ? 'partial' : 'completed';
  const notice = capture.partial
    ? '\n\n_Publisher description may be truncated by the extraction limit._'
    : '';
  return {
    status,
    todo: {
      ...todo,
      description: `${todo.description}\n\n## Publisher description\n\n${capture.markdown}${notice}\n\nSource: [YouTube video](${capture.sourceUrl}). Extracted with Jina Reader; not an AI summary.`,
      metadata: {
        ...todo.metadata,
        'youtube:enrichmentMode': 'description-chapters',
        'youtube:enrichmentStatus': status,
        'youtube:enrichmentCaptureId': capture._id,
        'youtube:enrichedAt': capture.fetchedAt,
      },
    },
  };
}
