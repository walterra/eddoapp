/**
 * Fullscreen chat page mount: navigation header (back / dock / profile /
 * logout), chat session sidebar, and the thread area for the selected
 * session.
 *
 * Composes the ported chat views (createChatSidebarView + session area over
 * createChatThreadView); the React host (page_wrapper.tsx) mounts it into a
 * slot element. The selected session persists across page opens through
 * localStorage (eddo.chat.lastSessionId), matching the React ChatPage.
 */

import {
  effect,
  effectScope,
  html,
  mount as mountTemplate,
  type TemplateResult,
} from '@orditojs/core';

import { ensureChatMountStyles } from './chat_mount_styles';
import { createInstantNewSession } from './chat_new_session';
import { createSessionArea, type SessionArea } from './chat_session_area';
import { createChatSidebarView } from './chat_sidebar_view';

/** localStorage key of the last selected session (React ChatPage parity). */
export const LAST_SESSION_KEY = 'eddo.chat.lastSessionId';

/** Options for {@link mountChatPage}. */
export interface ChatPageMountOptions {
  /** Session selected on mount; defaults to the stored last session. */
  readonly initialSessionId?: string | null;
  /** Navigates back to the todos view. */
  readonly onBack: () => void;
  /** Docks the chat into the todos sidebar. */
  readonly onDock: () => void;
  /** Opens the user profile. */
  readonly onProfile: () => void;
  /** Logs the user out. */
  readonly onLogout: () => void;
}

/** Reads the stored last session id (localStorage failures are ignored). */
export function getLastSessionId(): string | null {
  try {
    return localStorage.getItem(LAST_SESSION_KEY);
  } catch {
    return null;
  }
}

/** Stores the selected session id (localStorage failures are ignored). */
function saveLastSessionId(sessionId: string): void {
  try {
    localStorage.setItem(LAST_SESSION_KEY, sessionId);
  } catch {
    // Ignore localStorage errors
  }
}

/** The page header: back link plus dock/profile/logout actions. */
function headerTemplate(options: ChatPageMountOptions): TemplateResult {
  const action = (testId: string, title: string, onClick: () => void): TemplateResult => html`
    <button
      type="button"
      class="oc-btn oc-btn--ghost"
      data-testid=${testId}
      title=${title}
      onclick=${onClick}
    >
      ${title}
    </button>
  `;
  return html`<header class="oc-chat-page__header">
    <button
      type="button"
      data-testid="chat-page-back"
      title="Back to Todos"
      onclick=${options.onBack}
    >
      ← Back to Todos
    </button>
    <div class="oc-chat-page__actions">
      ${action('chat-page-dock', 'Dock', options.onDock)}
      ${action('chat-page-profile', 'Profile', options.onProfile)}
      ${action('chat-page-logout', 'Logout', options.onLogout)}
    </div>
  </header>`;
}

/**
 * Mounts the fullscreen chat page into a slot element.
 *
 * @param slot the host element the page renders into
 * @param options navigation callbacks and initial session
 * @return the full teardown
 */
export function mountChatPage(slot: HTMLElement, options: ChatPageMountOptions): () => void {
  ensureChatMountStyles();
  const scope = effectScope();
  let teardown: (() => void) | undefined;

  scope.run(() => {
    const area: SessionArea = createSessionArea({
      initialSessionId: options.initialSessionId ?? getLastSessionId(),
      // Instant-create flow (React opens a NewSessionDialog instead).
      onNewSession: createInstantNewSession((id) => area.selected.set(id)),
      emptyText: 'Select an existing session from the sidebar or start a new conversation.',
    });
    const sidebar = createChatSidebarView({
      onSelect: (id) => area.selected.set(id),
      selected: area.selected,
      emptyMessage: 'No chat sessions yet',
    });
    // Persist the selection across page opens (React ChatPage parity).
    effect(() => {
      const id = area.selected();
      if (id !== undefined) saveLastSessionId(id);
    });

    const template = html`<div class="oc-chat-page">
      ${headerTemplate(options)}
      <div class="flex min-h-0 flex-1">${sidebar.result}${area.result}</div>
    </div>`;
    teardown = mountTemplate(template, slot);

    scope.onDispose(() => {
      area.dispose();
      sidebar.dispose();
    });
  });

  return () => {
    scope.dispose();
    teardown?.();
    slot.textContent = '';
  };
}
