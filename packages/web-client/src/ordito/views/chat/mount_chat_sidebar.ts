/**
 * Docked chat sidebar mount: the todos-view sidebar surface ("dock" mode).
 *
 * Header with a session-list toggle, the selected session's name, and
 * expand/close actions; body with the collapsible session sidebar
 * (createChatSidebarView) plus the thread area for the selected session.
 * The React host (todos_view.tsx) mounts it into a slot element when the
 * sidebar opens. Session selection notifies the host so it can persist the
 * choice (chatSidebarSessionId preference).
 */

import {
  computed,
  effect,
  effectScope,
  html,
  mount as mountTemplate,
  signal,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';

import { chatSessionsResource } from './chat_api';
import { ensureChatMountStyles } from './chat_mount_styles';
import { createSessionArea, type SessionArea } from './chat_session_area';
import { createChatSidebarView } from './chat_sidebar_view';

/** Width of the docked sidebar (React ChatSidebar parity). */
export const CHAT_DOCK_WIDTH = 480;

/** Options for {@link mountChatSidebar}. */
export interface ChatSidebarMountOptions {
  /** Session selected on mount (host-persisted chatSidebarSessionId). */
  readonly initialSessionId?: string | null;
  /** Called when a session is selected (host persists the preference). */
  readonly onSelectSession: (sessionId: string) => void;
  /** Closes the sidebar. */
  readonly onClose: () => void;
  /** Expands the chat to the fullscreen view. */
  readonly onExpand: () => void;
}

/** Keeps the header title in sync with the selected session's name. */
function bindTitle(titleEl: HTMLElement, selected: Signal<string | undefined>): void {
  // The resource accessor is hoisted out of the effect (one accessor per
  // effect keeps data commits waking it).
  const sessions = chatSessionsResource();
  effect(() => {
    const id = selected();
    const list = sessions().data;
    const match = list?.find((session) => session._id === id);
    titleEl.textContent = match?.name ?? (id !== undefined ? id.slice(0, 8) : 'Chat');
  });
}

/** Interpolated nodes of the dock shell. */
interface DockParts {
  readonly listRoot: TemplateResult;
  readonly titleRoot: TemplateResult;
  readonly area: SessionArea;
  readonly options: ChatSidebarMountOptions;
  readonly toggleList: () => void;
}

/** Builds the dock shell: header (toggle/title/expand/close) plus body. */
function dockTemplate(parts: DockParts): TemplateResult {
  const { listRoot, titleRoot, area, options, toggleList } = parts;
  return html`<aside
    class="oc-chat-dock"
    style=${`width: ${CHAT_DOCK_WIDTH}px; min-width: ${CHAT_DOCK_WIDTH}px`}
    data-testid="chat-dock"
  >
    <header class="oc-chat-dock__header">
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          class="oc-btn oc-btn--ghost"
          data-testid="chat-dock-toggle"
          title="Toggle session list"
          onclick=${toggleList}
        >
          ☰
        </button>
        ${titleRoot}
      </div>
      <div class="flex items-center gap-1">
        <button
          type="button"
          class="oc-btn oc-btn--ghost"
          data-testid="chat-dock-expand"
          title="Expand to fullscreen"
          onclick=${options.onExpand}
        >
          ⤢
        </button>
        <button
          type="button"
          class="oc-btn oc-btn--ghost"
          data-testid="chat-dock-close"
          title="Close sidebar"
          onclick=${options.onClose}
        >
          ✕
        </button>
      </div>
    </header>
    <div class="flex min-h-0 flex-1">${listRoot}${area.result}</div>
  </aside>`;
}

/** Wires the collapsible session-list host around the sidebar view. */
function createListHost(
  sidebar: ReturnType<typeof createChatSidebarView>,
  showList: Signal<boolean>,
): TemplateResult {
  const listRoot = html`<div
    class="oc-chat-dock__list"
    hidden=${computed(() => (showList() ? undefined : 'true'))}
  ></div>`;
  const listEl = listRoot.fragment.querySelector('.oc-chat-dock__list')! as HTMLElement;
  for (const node of Array.from(sidebar.result.fragment.childNodes)) listEl.appendChild(node);
  return listRoot;
}

/**
 * Mounts the docked chat sidebar into a slot element.
 *
 * @param slot the host element the sidebar renders into
 * @param options selection notification and expand/close callbacks
 * @return the full teardown
 */
export function mountChatSidebar(slot: HTMLElement, options: ChatSidebarMountOptions): () => void {
  ensureChatMountStyles();
  const scope = effectScope();
  let teardown: (() => void) | undefined;

  scope.run(() => {
    const area: SessionArea = createSessionArea({ initialSessionId: options.initialSessionId });
    const sidebar = createChatSidebarView({
      onSelect: (id) => {
        area.selected.set(id);
        options.onSelectSession(id);
      },
    });
    const showList = signal(false);
    const titleRoot = html`<h2 class="oc-chat-dock__title" data-testid="chat-dock-title"></h2>`;
    const titleEl = titleRoot.fragment.querySelector('.oc-chat-dock__title')! as HTMLElement;
    bindTitle(titleEl, area.selected);
    const listRoot = createListHost(sidebar, showList);

    const template = dockTemplate({
      listRoot,
      titleRoot,
      area,
      options,
      toggleList: () => showList.set(!showList.peek()),
    });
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
