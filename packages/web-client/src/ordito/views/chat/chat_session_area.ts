/**
 * Shared session-area driver for the chat mounts (fullscreen page and
 * docked sidebar).
 *
 * Renders the thread area of a chat surface: the selected session's
 * {@link createChatThreadView} (thread view swaps on selection change, the
 * previous view disposes) plus the empty hint shown while no session is
 * selected. A second effect clears the selection when the selected session
 * leaves the sessions list (sidebar delete removes it optimistically).
 */

import {
  effect,
  effectScope,
  html,
  mount as mountTemplate,
  signal,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';

import { chatSessionsResource } from './chat_api';
import { createChatThreadView, type ChatThreadView } from './chat_thread_view';

/** Options for {@link createSessionArea}. */
export interface SessionAreaOptions {
  /** Session selected on mount, when one should be open immediately. */
  readonly initialSessionId?: string | null;
  /** Runs the empty-state "New Session" action (React parity). */
  readonly onNewSession?: () => void;
  /** Empty-state hint text (the fullscreen page worded differently). */
  readonly emptyText?: string;
}

/** Handle for a mounted session area. */
export interface SessionArea {
  /** The rendered tree (mount like any template). */
  readonly result: TemplateResult;
  /** The selected session signal (shared with the sidebar's onSelect). */
  readonly selected: Signal<string | undefined>;
  /** Tears everything down: thread view, mount, effects. */
  dispose(): void;
}

/** The chat-bubble glyph as a template-parsed SVG (emoji-free rendering). */
function chatGlyph(): TemplateResult {
  const template = document.createElement('template');
  template.innerHTML =
    `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" ` +
    `stroke-width="1.5" class="oc-chat-empty__icon" xmlns="http://www.w3.org/2000/svg">` +
    `<path stroke-linecap="round" stroke-linejoin="round" d="M8 12h.01M12 12h.01M16 12h.01` +
    `M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 ` +
    `3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"></path></svg>`;
  const first = template.content.firstElementChild;
  if (first === null) throw new Error('chat: empty-state icon failed to parse');
  const fragment = document.createDocumentFragment();
  fragment.append(first);
  return { fragment, dispose: (): void => undefined };
}

/** The empty state shown while no session is selected (React parity). */
function emptyHint(onNewSession: () => void, text: string): TemplateResult {
  return html`<div class="oc-chat-empty" data-testid="chat-empty-hint">
    ${chatGlyph()}
    <p class="text-sm">${text}</p>
    <button type="button" class="oc-chat-empty__new" onclick=${onNewSession}>+ New Session</button>
  </div>`;
}

/**
 * Swaps the thread view when the selection changes.
 *
 * @param areaEl the DOM host for the thread view's rendered nodes
 * @param emptyEl the empty-hint element toggled by selection
 * @param selected the selection signal
 * @return the teardown of the current thread mount
 */
function renderSelection(
  areaEl: HTMLElement,
  emptyEl: HTMLElement,
  selected: Signal<string | undefined>,
): () => void {
  let thread: ChatThreadView | undefined;
  let teardown: (() => void) | undefined;
  effect(() => {
    const id = selected();
    teardown?.();
    teardown = undefined;
    thread?.dispose();
    thread = undefined;
    areaEl.textContent = '';
    if (id === undefined) {
      emptyEl.removeAttribute('hidden');
      return;
    }
    emptyEl.setAttribute('hidden', '');
    thread = createChatThreadView(id, { virtual: {} });
    teardown = mountTemplate(thread.result, areaEl);
  });
  return () => {
    teardown?.();
  };
}

/** Clears the selection when the selected session leaves the sessions list. */
function watchRemovedSession(selected: Signal<string | undefined>): void {
  // The resource accessor is hoisted: reading resource() inside the effect
  // would not wake it on data commits (same-key entries share one state
  // signal; keep one accessor per effect).
  const sessions = chatSessionsResource();
  effect(() => {
    const list = sessions().data;
    if (list === undefined) return;
    const id = selected.peek();
    if (id === undefined) return;
    if (!list.some((session) => session._id === id)) selected.set(undefined);
  });
}

/**
 * Creates the session area (thread view + empty hint) for one chat mount.
 *
 * @param options the initial selection
 * @return the session area handle
 */
export function createSessionArea(options: SessionAreaOptions = {}): SessionArea {
  const scope = effectScope();
  let selected!: Signal<string | undefined>;
  let result!: TemplateResult;

  scope.run(() => {
    selected = signal<string | undefined>(options.initialSessionId ?? undefined);
    const areaRoot = html`<div class="oc-chat-area" data-testid="chat-thread-area"></div>`;
    const emptyRoot = emptyHint(
      options.onNewSession ?? ((): void => undefined),
      options.emptyText ?? 'Select a session or start a new conversation',
    );
    const areaEl = areaRoot.fragment.querySelector('.oc-chat-area')! as HTMLElement;
    const emptyEl = emptyRoot.fragment.querySelector('.oc-chat-empty')! as HTMLElement;
    const disposeRender = renderSelection(areaEl, emptyEl, selected);
    watchRemovedSession(selected);

    result = html`<main class="oc-chat-area__main">${emptyRoot}${areaRoot}</main>`;

    scope.onDispose(() => {
      disposeRender();
    });
  });

  return { result, selected, dispose: () => scope.dispose() };
}
