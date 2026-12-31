/**
 * App-shell state: the active view, the chat sidebar visibility, and the
 * preference persistence for both.
 *
 * Port of the React page_wrapper state (useChatSidebar + the audit
 * sidebar wiring): the shell view switches between the todos layout, the
 * profile page, and the fullscreen chat; the chat sidebar dock opens and
 * closes from the header toggle and persists `chatSidebarOpen` /
 * `chatSidebarSessionId` through PUT /api/users/preferences. The audit
 * sidebar state itself lives in audit_sidebar_state.ts; the shell wires
 * its persistence callback and seeds it from stored preferences.
 */

import { signal, type Signal } from '@orditojs/core';

import { apiRequest } from '../../../api/http';
import type { UpdatePreferencesData } from '../../../hooks/use_profile_types';

/** The three top-level shell views (React parity: AppView). */
export type AppView = 'todos' | 'profile' | 'chat';

/** Stored shell preferences the shell hydrates from. */
export interface ShellPreferences {
  readonly chatSidebarOpen?: boolean;
  readonly chatSidebarSessionId?: string;
}

/** Reactive shell state and actions. */
export interface ShellState {
  readonly appView: Signal<AppView>;
  readonly chatSidebarOpen: Signal<boolean>;
  readonly chatSidebarSessionId: Signal<string | null>;
  /** Switches the top-level view. */
  showView(view: AppView): void;
  /** Flips the chat sidebar dock open/closed (header toggle). */
  toggleChatSidebar(): void;
  /** Opens the dock, optionally selecting a session, and persists. */
  openChatSidebar(sessionId?: string): void;
  /** Closes the dock and persists. */
  closeChatSidebar(): void;
  /** Sets the selected session and persists it. */
  setChatSession(sessionId: string | null): void;
  /** Applies stored preferences without persisting. */
  hydrate(prefs: ShellPreferences): void;
  /** Restores the defaults (tests and teardown). */
  reset(): void;
}

/**
 * Persists a preferences update, fire-and-forget with an error log.
 *
 * @param update the fields to write; omitted keys stay untouched server-side
 */
export function persistShellPreferences(update: UpdatePreferencesData): void {
  apiRequest<unknown>('/api/users/preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  }).catch((error: unknown) => console.error('app-shell: save failed', error));
}

/** Builds the chat-actions closure set over the two signals. */
function createChatActions(state: {
  readonly chatSidebarOpen: Signal<boolean>;
  readonly chatSidebarSessionId: Signal<string | null>;
}): Pick<
  ShellState,
  'toggleChatSidebar' | 'openChatSidebar' | 'closeChatSidebar' | 'setChatSession'
> {
  const open = (sessionId?: string): void => {
    state.chatSidebarOpen.set(true);
    if (sessionId !== undefined) state.chatSidebarSessionId.set(sessionId);
    persistShellPreferences({
      chatSidebarOpen: true,
      ...(sessionId !== undefined ? { chatSidebarSessionId: sessionId } : {}),
    });
  };
  return {
    toggleChatSidebar: (): void => {
      if (state.chatSidebarOpen.peek()) {
        persistShellPreferences({ chatSidebarOpen: false });
        state.chatSidebarOpen.set(false);
      } else {
        open();
      }
    },
    openChatSidebar: open,
    closeChatSidebar: (): void => {
      persistShellPreferences({ chatSidebarOpen: false });
      state.chatSidebarOpen.set(false);
    },
    setChatSession: (sessionId): void => {
      state.chatSidebarSessionId.set(sessionId);
      persistShellPreferences({ chatSidebarSessionId: sessionId ?? undefined });
    },
  };
}

/**
 * Creates an independent shell state instance; tests create their own.
 *
 * @return the reactive shell state
 */
export function createShellState(): ShellState {
  const appView = signal<AppView>('todos');
  const chatSidebarOpen = signal<boolean>(false);
  const chatSidebarSessionId = signal<string | null>(null);
  return {
    appView,
    chatSidebarOpen,
    chatSidebarSessionId,
    showView: (view): void => appView.set(view),
    ...createChatActions({ chatSidebarOpen, chatSidebarSessionId }),
    hydrate: (prefs): void => {
      if (prefs.chatSidebarOpen !== undefined) chatSidebarOpen.set(prefs.chatSidebarOpen);
      if (prefs.chatSidebarSessionId !== undefined) {
        chatSidebarSessionId.set(prefs.chatSidebarSessionId ?? null);
      }
    },
    reset: (): void => {
      appView.set('todos');
      chatSidebarOpen.set(false);
      chatSidebarSessionId.set(null);
    },
  };
}

/** The module-level shell state singleton shared by every mount. */
export const shellState: ShellState = createShellState();
