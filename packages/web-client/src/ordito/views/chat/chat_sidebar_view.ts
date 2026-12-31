/**
 * ordito sidebar view for chat sessions.
 *
 * Renders the keyed sessions list (["chat","sessions"]) newest first with
 * per-session select/delete actions and a new-session action backed by
 * createSessionMutation. Session cards rebuild when the list changes; the
 * delete action removes the session optimistically from the cached list
 * (and its thread cache) via deleteSessionMutation.
 */

import {
  computed,
  effect,
  effectScope,
  html,
  type Computed,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { cx } from '@orditojs/ui-components';

import type { ChatSession } from '@eddo/core-shared';

import { chatSessionsResource, createSessionMutation, deleteSessionMutation } from './chat_api';

/** Options for {@link createChatSidebarView}. */
export interface ChatSidebarOptions {
  /** Called when a session is selected or newly created. */
  readonly onSelect?: (sessionId: string) => void;
  /** Selected session id (tracked); selected cards highlight (React parity). */
  readonly selected?: Signal<string | undefined>;
  /** Maximum number of cards; the dock mini list shows 10 (React parity). */
  readonly limit?: number;
  /** Empty-list message text. */
  readonly emptyMessage?: string;
}

/** Handle for a mounted chat sidebar view. */
export interface ChatSidebarView {
  /** The rendered tree (mount like any template). */
  readonly result: TemplateResult;
  /** Tears everything down: effects, listeners, nested templates. */
  dispose(): void;
}

/** Handlers wired into one session card. */
interface SessionCardHandlers {
  onSelect: () => void;
  onDelete: () => void;
}

/** Display label for a session card (React SessionItem parity). */
function sessionLabel(session: ChatSession): string {
  return session.name ?? `Session ${session._id.slice(0, 8)}`;
}

/** Builds one session card: select button, status badge, delete button. */
function sessionCard(
  session: ChatSession,
  handlers: SessionCardHandlers,
  selectedClass: Computed<string>,
): TemplateResult {
  return html`<div class="oc-chat-session" role="listitem">
    <button
      type="button"
      class=${computed(() => cx('oc-chat-session__select', selectedClass()))}
      onclick=${handlers.onSelect}
    >
      <span class="oc-chat-session__name">${sessionLabel(session)}</span>
      <span class="oc-chat-session__state">${session.containerState}</span>
    </button>
    <button
      type="button"
      class="${cx('oc-btn', 'oc-btn--ghost', 'oc-chat-session__delete')}"
      aria-label="Delete session"
      onclick=${handlers.onDelete}
    >
      ✕
    </button>
  </div>`;
}

/** Selected-card highlight class bound to the selection signal. */
function selectedClassFor(
  session: ChatSession,
  selected: Signal<string | undefined> | undefined,
): Computed<string> {
  return computed(() => (selected?.() === session._id ? 'oc-chat-session__select--selected' : ''));
}

/** Newest-updated-first sessions capped to the limit (React parity). */
function visibleSessions(data: readonly ChatSession[] | undefined, limit: number): ChatSession[] {
  return [...(data ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit);
}

/** Swaps the container children for the given templates. */
function swapChildren(container: HTMLElement, children: readonly TemplateResult[]): void {
  container.replaceChildren();
  for (const child of children) {
    for (const node of [...child.fragment.childNodes]) container.appendChild(node);
  }
}

/** Creates the chat sessions sidebar view. */
export function createChatSidebarView(options: ChatSidebarOptions = {}): ChatSidebarView {
  const scope = effectScope();
  let result!: TemplateResult;

  scope.run(() => {
    const sessions = chatSessionsResource();
    // Self-load: the sidebar owns its data lifecycle (resources fetch lazily).
    void sessions.refresh();
    const createMutation = createSessionMutation();
    const deleteMutation = deleteSessionMutation();
    // Cards stay alive between renders (their listeners must survive);
    // superseded cards are disposed on rebuild and at scope teardown.
    let cards: TemplateResult[] = [];

    const handlers = (session: ChatSession): SessionCardHandlers => ({
      onSelect: () => options.onSelect?.(session._id),
      onDelete: () => void deleteMutation.run(session._id).catch(() => undefined),
    });

    const header = html`<div class="oc-chat-sidebar__header"><h2>Chat sessions</h2></div>`;
    const listRoot = html`<div class="oc-chat-sessions" role="list"></div>`;
    const listEl = listRoot.fragment.querySelector('.oc-chat-sessions') as HTMLElement;
    const newSession = html`<button
      type="button"
      class="oc-chat-sidebar__new"
      onclick=${() =>
        void createMutation.run({}).then((session) => options.onSelect?.(session._id))}
    >
      New session
    </button>`;
    const emptyRoot = html`<div class="oc-chat-sidebar__empty">
      ${options.emptyMessage ?? 'No sessions yet'}
    </div>`;

    effect(() => {
      // React parity: newest updatedAt first, capped to the list limit.
      const data = visibleSessions(sessions().data, options.limit ?? Number.POSITIVE_INFINITY);
      for (const card of cards) card.dispose();
      if (data.length === 0) {
        cards = [];
        swapChildren(listEl, [emptyRoot]);
        return;
      }
      cards = data.map((session) =>
        sessionCard(session, handlers(session), selectedClassFor(session, options.selected)),
      );
      swapChildren(listEl, cards);
    });

    scope.onDispose(() => {
      for (const card of cards) card.dispose();
    });

    result = html`<aside class="oc-chat-sidebar">${header}${listRoot}${newSession}</aside>`;
  });

  return { result, dispose: () => scope.dispose() };
}
