/**
 * Assistant panel message rendering (kit parts model, ordito #115).
 *
 * Projects committed panel entries onto chat-kit messages carrying the
 * kit's parts model: user text (plus image parts), assistant thinking /
 * images / markdown text parts, and tool parts resolved by the matching
 * toolResult. The render hook consumes the message's parts alone — no
 * entry lookup — and wraps renders in the kit's `oc-chat__msg--{role}`
 * wrapper because messageList inserts custom renders without a role wrapper.
 * The custom render survives the kit's default parts renderer because it
 * inserts text parts as plain text; assistant text needs markdown.
 */

import type { Signal, TemplateResult } from '@orditojs/core';
import { computed, html } from '@orditojs/core';
import type {
  ChatKitHandle,
  ChatMessage,
  ChatMessagePart,
  ToolStatus,
} from '@orditojs/ui-components';
import { toolCard } from '@orditojs/ui-components';

import { markdownView } from '../../markdown_view';
import { type PanelEntry } from './assistant_entries';

/** Merges template parts into one disposable template. */
export function composeTemplates(parts: readonly TemplateResult[]): TemplateResult {
  const fragment = document.createDocumentFragment();
  for (const part of parts) {
    for (const node of Array.from(part.fragment.childNodes)) fragment.appendChild(node);
  }
  return { fragment, dispose: () => parts.forEach((part) => part.dispose()) };
}

/** Builds the parts of one committed entry (thinking, images, text). */
function partsOfEntry(entry: Extract<PanelEntry, { kind: 'assistant' }>): ChatMessagePart[] {
  const parts: ChatMessagePart[] = [];
  if (entry.thinking !== undefined && entry.thinking !== '') {
    parts.push({ kind: 'thinking', text: entry.thinking });
  }
  for (const src of entry.images ?? []) parts.push({ kind: 'image', src, alt: 'Attached image' });
  if (entry.content !== '') parts.push({ kind: 'text', text: entry.content });
  return parts;
}

/** The tool-result payload carried on a tool part (undefined while running). */
interface ToolResultPayload {
  readonly text: unknown;
  readonly isError: boolean;
}

/** Projects one committed entry onto its kit message. */
export function toChatMessage(entry: PanelEntry): ChatMessage {
  if (entry.kind === 'tool') {
    const result: ToolResultPayload | undefined =
      entry.status === 'running'
        ? undefined
        : { text: entry.result, isError: entry.status === 'errored' };
    return {
      id: entry.id,
      role: 'assistant',
      content: JSON.stringify(entry),
      parts: [{ kind: 'tool', call: { name: entry.name, args: entry.args }, result }],
    };
  }
  if (entry.kind === 'user') {
    const images: ChatMessagePart[] = (entry.images ?? []).map((src) => ({
      kind: 'image' as const,
      src,
      alt: 'Attached image',
    }));
    if (images.length === 0) {
      return { id: entry.id, role: 'user', content: entry.content };
    }
    const rich =
      entry.content === '' ? images : [...images, { kind: 'text' as const, text: entry.content }];
    return { id: entry.id, role: 'user', content: entry.content, parts: rich };
  }
  const parts = partsOfEntry(entry);
  return {
    id: entry.id,
    role: 'assistant',
    content: entry.content,
    ...(parts.length === 0 ? {} : { parts }),
  };
}

/** Wraps an entry render in the chat-kit message wrapper (role alignment). */
function wrapMessage(
  id: string,
  role: 'user' | 'assistant',
  inner: TemplateResult,
): TemplateResult {
  const wrapper = document.createElement('div');
  wrapper.className = `oc-chat__msg oc-chat__msg--${role}`;
  wrapper.setAttribute('data-message-id', id);
  for (const child of Array.from(inner.fragment.childNodes)) wrapper.appendChild(child);
  const fragment = document.createDocumentFragment();
  fragment.appendChild(wrapper);
  return { fragment, dispose: () => inner.dispose() };
}

/** Renders one attached image. */
function imageOf(src: string): TemplateResult {
  return html`<img class="oc-assistant__image" alt="Attached image" src="${src}" />`;
}

/** Derives the tool status from a tool part's result payload. */
function toolStatusOf(part: ChatMessagePart): ToolStatus {
  if (part.kind !== 'tool') return 'done';
  const result = part.result as ToolResultPayload | undefined;
  if (result === undefined) return 'running';
  return result.isError ? 'errored' : 'done';
}

/** Renders a tool part as a collapsible tool card. */
function renderToolCard(part: ChatMessagePart): ChatKitHandle {
  const call = (part.kind === 'tool' ? part.call : undefined) as
    { name?: unknown; args?: unknown } | undefined;
  const result = (part.kind === 'tool' ? part.result : undefined) as ToolResultPayload | undefined;
  return toolCard({
    name: typeof call?.name === 'string' ? call.name : '',
    status: computed<ToolStatus>(() => toolStatusOf(part)),
    args: call?.args,
    result: result?.text,
  });
}

/** Renders one part: markdown text, thinking details, image, or tool card. */
function renderPart(part: ChatMessagePart): TemplateResult {
  switch (part.kind) {
    case 'text':
      return markdownView(part.text);
    case 'thinking':
      return html`<details class="oc-assistant__thinking">
        <summary>Thinking</summary>
        <p>${part.text}</p>
      </details>`;
    case 'image':
      return imageOf(part.src);
    case 'tool':
      return renderToolCard(part).result;
  }
}

/** Renders one part with role awareness: user text stays plain text. */
function renderPartOf(role: 'user' | 'assistant', part: ChatMessagePart): TemplateResult {
  if (role === 'user' && part.kind === 'text') {
    return html`<span class="oc-assistant__user-text">${part.text}</span>`;
  }
  return renderPart(part);
}

/**
 * Renders one kit message from its parts (#115 model): no lookup into the
 * committed entries — the message carries everything. Plain messages keep
 * the simple path (user text as text, assistant text as markdown).
 *
 * @param msg the kit message to render
 * @return the rendered template, or the plain content string for users
 */
export function renderMessage(msg: ChatMessage): TemplateResult | string {
  if (msg.parts === undefined) {
    return msg.role === 'user'
      ? msg.content
      : wrapMessage(msg.id, 'assistant', markdownView(msg.content));
  }
  const bodies = msg.parts.map((part) => renderPartOf(msg.role, part));
  const body = bodies.length === 1 ? bodies[0] : composeTemplates(bodies);
  return wrapMessage(msg.id, msg.role, body);
}

/**
 * True while the stream is pending or streaming.
 *
 * @param status the current stream status
 * @return true while the request is live
 */
export function isStreaming(status: string): boolean {
  return status === 'pending' || status === 'streaming';
}

/** The failure-notice surface (hidden while no failure is set). */
export function createErrorSurface(failure: Signal<string | null>): {
  hidden: () => string | undefined;
  label: () => string;
} {
  return {
    hidden: computed(() => (failure() === null ? 'true' : undefined)),
    label: computed(() => failure() ?? ''),
  };
}
