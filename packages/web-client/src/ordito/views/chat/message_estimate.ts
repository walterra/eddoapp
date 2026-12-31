/**
 * Height estimation for the kit's virtualized messageList (ordito #65).
 *
 * {@link estimateChatMessage} approximates a message's rendered height from
 * its text length and rich parts — the pre-measurement fallback the kit
 * consults until a fresh DOM measurement lands. {@link virtualListOptions}
 * merges caller-supplied virtual options with the default estimator so
 * views can adopt windowing with `virtual: {}` or tune it per surface.
 */

import type {
  ChatMessage,
  ChatMessagePart,
  MessageListVirtualOptions,
} from '@orditojs/ui-components';

/** Base message height (padding, margins) in px. */
const BASE_PX = 48;
/** Height of one estimated text line in px. */
const LINE_PX = 20;
/** Assumed characters per estimated text line. */
const CHARS_PER_LINE = 60;
/** Height budget of one image part in px. */
const IMAGE_PX = 160;
/** Height budget of one tool part in px. */
const TOOL_PX = 96;

/** Approximate text length contributed by one part. */
function partTextLength(part: ChatMessagePart): number {
  switch (part.kind) {
    case 'text':
    case 'thinking':
      return part.text.length;
    case 'image':
      return 0;
    case 'tool':
      return CHARS_PER_LINE;
  }
}

/**
 * Estimates one chat message's rendered height in px.
 *
 * @param msg the message to estimate
 * @return positive pixel estimate (base + text lines + rich parts)
 */
export function estimateChatMessage(msg: ChatMessage): number {
  const textLength =
    msg.parts === undefined
      ? msg.content.length
      : msg.parts.map(partTextLength).reduce((sum, length) => sum + length, 0);
  let px = BASE_PX + Math.max(1, Math.ceil(textLength / CHARS_PER_LINE)) * LINE_PX;
  for (const part of msg.parts ?? []) {
    if (part.kind === 'image') px += IMAGE_PX;
    if (part.kind === 'tool') px += TOOL_PX;
  }
  return px;
}

/**
 * Builds the messageList virtual options from caller overrides.
 *
 * @param options virtual overrides; undefined keeps the plain path
 * @return virtual options with the default estimator, or undefined
 */
export function virtualListOptions(
  options?: Partial<MessageListVirtualOptions>,
): MessageListVirtualOptions | undefined {
  if (options === undefined) return undefined;
  return {
    estimateSize: options.estimateSize ?? estimateChatMessage,
    overscan: options.overscan,
    viewport: options.viewport,
    measure: options.measure,
  };
}
