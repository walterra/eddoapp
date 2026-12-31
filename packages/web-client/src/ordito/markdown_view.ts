/**
 * Markdown rendering for ordito views.
 *
 * Static sources render through @orditojs/markdown's cached `markdown()`
 * path. Live sources (assistant answers, streamed chat) use
 * `createStreamRenderer` so the stable prefix keeps DOM identity while
 * the unstable tail re-renders cheaply.
 */

import { createStreamRenderer, markdown, type StreamRenderer } from '@orditojs/markdown';

/** Renders a static markdown source as an ordito template. */
export function markdownView(source: string) {
  return markdown(source);
}

/**
 * Creates a streaming-safe renderer for one assistant/chat surface.
 *
 * Call the returned handle's render method as the stream's text grows;
 * stable blocks render once and keep node identity, the tail re-renders
 * through a bounded LRU.
 *
 * @return the stream renderer handle from @orditojs/markdown
 */
export function createChatMarkdownRenderer(): StreamRenderer {
  return createStreamRenderer();
}

export { markdown };
