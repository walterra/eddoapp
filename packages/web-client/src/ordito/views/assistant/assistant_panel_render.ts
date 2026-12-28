/**
 * Assistant panel message rendering.
 *
 * Maps committed panel entries onto chat-kit messages and their rendered
 * output: user text (plus attached images), assistant markdown with
 * thinking details and image blocks, and collapsible tool cards. Messages
 * wrap in the kit's `oc-chat__msg--{role}` wrapper because messageList
 * inserts custom renders without a role wrapper.
 */

import type { Signal, TemplateResult } from '@orditojs/core';
import { computed, html } from '@orditojs/core';
import { toolCard, type ChatMessage } from '@orditojs/ui-components';

import { markdownView } from '../../markdown_view';
import { type PanelEntry, type ToolStatus } from './assistant_entries';

/** A chat-kit component handle: rendered result plus teardown. */
interface ChatKitHandle {
  result: TemplateResult;
  dispose(): void;
}

/** Merges template parts into one disposable template. */
export function composeTemplates(parts: readonly TemplateResult[]): TemplateResult {
  const fragment = document.createDocumentFragment();
  for (const part of parts) {
    for (const node of Array.from(part.fragment.childNodes)) fragment.appendChild(node);
  }
  return { fragment, dispose: () => parts.forEach((part) => part.dispose()) };
}

/** Maps a committed entry to its chat-kit message. */
export function toChatMessage(entry: PanelEntry): ChatMessage {
  if (entry.kind === 'tool')
    return { id: entry.id, role: 'assistant', content: JSON.stringify(entry) };
  return { id: entry.id, role: entry.kind, content: entry.content };
}

/** Renders a tool-call card from a tool entry. */
function renderToolCard(entry: Extract<PanelEntry, { kind: 'tool' }>): ChatKitHandle {
  return toolCard({
    name: entry.name,
    status: computed<ToolStatus>(() => entry.status),
    args: entry.args,
    result: entry.result,
  });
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

/** Builds the assistant body: thinking, images, then markdown text. */
function renderAssistantBody(entry: Extract<PanelEntry, { kind: 'assistant' }>): TemplateResult {
  const parts: TemplateResult[] = [];
  if (entry.thinking !== undefined && entry.thinking !== '') {
    parts.push(
      html`<details class="oc-assistant__thinking">
        <summary>Thinking</summary>
        <p>${entry.thinking}</p>
      </details>`,
    );
  }
  for (const src of entry.images ?? []) parts.push(imageOf(src));
  parts.push(markdownView(entry.content));
  return composeTemplates(parts);
}

/** Builds the user body: plain text plus any attached images. */
function renderUserBody(entry: Extract<PanelEntry, { kind: 'user' }>): TemplateResult {
  const parts: TemplateResult[] = [];
  for (const src of entry.images ?? []) parts.push(imageOf(src));
  parts.push(html`<span class="oc-assistant__user-text">${entry.content}</span>`);
  return composeTemplates(parts);
}

/** Renders one committed entry, or plain markdown when unknown. */
function renderEntry(entry: PanelEntry, id: string): TemplateResult | string {
  if (entry.kind === 'tool') return wrapMessage(id, 'assistant', renderToolCard(entry).result);
  if (entry.kind === 'user') {
    return entry.images === undefined || entry.images.length === 0
      ? entry.content
      : wrapMessage(id, 'user', renderUserBody(entry));
  }
  return wrapMessage(id, 'assistant', renderAssistantBody(entry));
}

/**
 * Builds the messageList render hook over a thread entries source.
 *
 * @param entries the committed entries signal
 * @return the render hook
 */
export function createRenderMessage(
  entries: Signal<readonly PanelEntry[]>,
): (message: ChatMessage) => TemplateResult | string {
  return (message) => {
    const committed = entries().find((entry) => entry.id === message.id);
    return committed === undefined
      ? markdownView(message.content)
      : renderEntry(committed, message.id);
  };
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
