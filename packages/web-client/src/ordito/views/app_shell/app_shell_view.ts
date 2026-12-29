/**
 * The authenticated app shell (ordito).
 *
 * Replaces the React host (eddo.tsx + page_wrapper.tsx + todos_view.tsx):
 * the header (logo, search, assistant/chat/activity toggles, profile,
 * logout), the ordito filter bar, the content container (board/table
 * islands, graph slot), the sidebars (audit, durable assistant, chat
 * dock), and the global todo flyout are all ordito views owned by one
 * scope. Top-level view switching ('todos' | 'profile' | 'chat') re-renders
 * the root; chat-sidebar and audit visibility live in their module
 * singletons and persist through user preferences.
 *
 * React remains only behind the graph slot and the profile slot (interop
 * adapters) and in the client bootstrap (auth gate).
 */

import {
  effect,
  effectScope,
  html,
  mount as mountTemplate,
  type TemplateResult,
} from '@orditojs/core';

import { profileResource } from '../../profile_resources';
import { disposeOrditoRuntime, getOrditoRuntime } from '../../shell/ordito_runtime';
import { mountAuditSidebar } from '../audit/audit_sidebar';
import { auditSidebar } from '../audit/audit_sidebar_state';
import { authState } from '../auth/auth_state';
import { mountChatPage } from '../chat/mount_chat_page';
import { mountChatSidebar } from '../chat/mount_chat_sidebar';
import { mountDurableSidebar } from '../durable_sidebar/durable_sidebar';
import { mountFilterBar } from '../filter_bar/filter_bar_view';
import { mountTodoFlyout } from '../flyout/flyout_panel';
import { mountContentContainer } from './content_container';
import { headerTemplate, wireHeaderShortcut } from './header_view';
import { mountProfileSlot } from './profile_slot';
import { persistShellPreferences, shellState } from './shell_state';

/** The todos layout: header, filter bar, content, footer, sidebar slots. */
function todosLayout(): TemplateResult {
  return html`<div class="flex h-screen w-full flex-col overflow-hidden" data-testid="app-shell">
    <div class="flex min-h-0 flex-1">
      <main class="min-w-0 flex-1 overflow-auto px-4 pt-4 pb-3" role="main">
        ${headerTemplate()}
        <div data-testid="filter-bar-slot"></div>
        <div data-testid="content-container"></div>
        <footer class="mt-8 pb-3">
          <a href="https://eddoapp.com" rel="noreferrer" target="_BLANK">eddoapp.com</a>
        </footer>
      </main>
      <div class="contents" data-testid="audit-sidebar-slot"></div>
      <div class="contents" data-testid="assistant-sidebar-slot"></div>
      <div class="contents" data-testid="chat-sidebar-slot"></div>
    </div>
  </div>`;
}

/** Mounts and disposes the chat dock slot while the chat state is open. */
function wireChatSidebarDock(slot: HTMLElement): () => void {
  let disposeDock = (): void => undefined;
  effect(() => {
    if (!shellState.chatSidebarOpen()) {
      disposeDock();
      return;
    }
    disposeDock = mountChatSidebar(slot, {
      initialSessionId: shellState.chatSidebarSessionId.peek(),
      onSelectSession: (sessionId): void => shellState.setChatSession(sessionId),
      onClose: (): void => shellState.closeChatSidebar(),
      onExpand: (): void => {
        shellState.closeChatSidebar();
        shellState.showView('chat');
      },
    });
  });
  return (): void => disposeDock();
}

/** Seeds the shell/audit state from profile preferences. */
function wireProfilePreferences(): void {
  const profile = profileResource();
  effect(() => {
    const prefs = profile().data?.preferences;
    if (prefs === undefined) return;
    if (prefs.activitySidebarOpen !== undefined) {
      auditSidebar.initExpanded(prefs.activitySidebarOpen);
    }
    shellState.hydrate({
      chatSidebarOpen: prefs.chatSidebarOpen,
      chatSidebarSessionId: prefs.chatSidebarSessionId,
    });
  });
}

/** Persists sidebar-expansion changes to the user preferences. */
function wireAuditPersistence(): void {
  auditSidebar.onExpandedChange((open: boolean): void => {
    persistShellPreferences({ activitySidebarOpen: open });
  });
}

/** Builds one top-level view into the shell root. */
function renderTodosView(root: HTMLElement): () => void {
  const scope = effectScope();
  const disposers: (() => void)[] = [];
  scope.run(() => {
    const layout = todosLayout();
    const disposeLayout = mountTemplate(layout, root);
    const slot = (testId: string): HTMLElement =>
      root.querySelector(`[data-testid="${testId}"]`) as HTMLElement;
    // The search trigger lives in the header, not the filter bar; resolve it
    // against the shell root so the ⌘K shortcut finds its anchor.
    const searchTriggerEl = root.querySelector('button[aria-label="Search todos"]');
    disposers.push(
      mountFilterBar(slot('filter-bar-slot')),
      mountContentContainer(slot('content-container')),
      mountAuditSidebar(slot('audit-sidebar-slot')),
      mountDurableSidebar(slot('assistant-sidebar-slot')),
      wireHeaderShortcut(() => searchTriggerEl),
      wireChatSidebarDock(slot('chat-sidebar-slot')),
      disposeLayout,
    );
  });
  return (): void => {
    for (const dispose of disposers) dispose();
    scope.dispose();
  };
}

/** Builds the fullscreen chat page into the shell root. */
function renderChatView(root: HTMLElement): () => void {
  const slot = document.createElement('div');
  slot.className = 'h-screen w-full';
  slot.dataset.testid = 'chat-page-slot';
  root.append(slot);
  return mountChatPage(slot, {
    onBack: (): void => shellState.showView('todos'),
    onDock: (): void => {
      shellState.openChatSidebar();
      shellState.showView('todos');
    },
    onProfile: (): void => shellState.showView('profile'),
    onLogout: (): void => authState.logout(),
  });
}

/** Builds the profile page (React via the adapter) into the shell root. */
function renderProfileView(root: HTMLElement): () => void {
  const slot = document.createElement('div');
  root.append(slot);
  return mountProfileSlot(slot, { onClose: (): void => shellState.showView('todos') });
}

/** Renders the current top-level view into the root; returns its teardown. */
function renderView(root: HTMLElement): () => void {
  const view = shellState.appView();
  root.replaceChildren();
  const scope = effectScope();
  let dispose = (): void => undefined;
  scope.run(() => {
    if (view === 'profile') dispose = renderProfileView(root);
    else if (view === 'chat') dispose = renderChatView(root);
    else dispose = renderTodosView(root);
  });
  return (): void => {
    scope.dispose();
    dispose();
  };
}

/**
 * Mounts the authenticated app shell into `root`.
 *
 * Starts the ordito runtime (the /api/changes bridge that keeps the
 * ["todos"] resources live), mounts the global todo flyout, wires profile
 * preference hydration, and re-renders the root whenever the active view
 * switches.
 *
 * @param root the element the shell renders into
 * @return disposer tearing down views, flyout, and the runtime bridge
 */
export function appShellView(root: HTMLElement): () => void {
  getOrditoRuntime();
  const scope = effectScope();
  let disposeView = (): void => undefined;
  let disposeFlyout = (): void => undefined;
  let disposed = false;
  scope.run(() => {
    disposeFlyout = mountTodoFlyout();
    wireProfilePreferences();
    wireAuditPersistence();
    effect(() => {
      disposeView();
      disposeView = renderView(root);
    });
  });
  return (): void => {
    if (disposed) return;
    disposed = true;
    disposeView();
    root.replaceChildren();
    disposeFlyout();
    auditSidebar.onExpandedChange(undefined);
    scope.dispose();
    disposeOrditoRuntime();
  };
}
