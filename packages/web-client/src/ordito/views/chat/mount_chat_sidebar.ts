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
import { createInstantNewSession } from './chat_new_session';
import { createSessionArea, type SessionArea } from './chat_session_area';
import { createChatSidebarView } from './chat_sidebar_view';

/** Width of the docked sidebar (React ChatSidebar parity). */
export const CHAT_DOCK_WIDTH = 480;

/** Header icon path data (Heroicons v1 outline, React header parity). */
const HEADER_ICON_PATHS = {
  chevronLeft: 'M15 19l-7-7 7-7',
  chevronRight: 'M9 5l7 7-7 7',
  externalLink: 'M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14',
  plus: 'M12 4v16m8-8H4',
  close: 'M6 18L18 6M6 6l12 12',
} as const;

/** The icon names the dock header renders. */
type HeaderIconName = keyof typeof HEADER_ICON_PATHS;

/** Builds a header icon as a template-parsed SVG fragment. */
function headerIcon(name: HeaderIconName): TemplateResult {
  const template = document.createElement('template');
  template.innerHTML =
    `<svg stroke="currentColor" fill="none" stroke-width="2" viewBox="0 0 24 24" ` +
    `aria-hidden="true" height="1em" width="1em" xmlns="http://www.w3.org/2000/svg">` +
    `<path stroke-linecap="round" stroke-linejoin="round" ` +
    `d="${HEADER_ICON_PATHS[name]}"></path></svg>`;
  const first = template.content.firstElementChild;
  if (first === null) throw new Error(`chat: header icon "${name}" failed to parse`);
  const fragment = document.createDocumentFragment();
  fragment.append(first);
  return { fragment, dispose: (): void => undefined };
}

/** Options for {@link mountChatSidebar}. */
export interface ChatSidebarMountOptions {
  /** Session selected on mount (host-persisted chatSidebarSessionId). */
  readonly initialSessionId?: string | null;
  /** Called when a session is selected (host persists the preference). */
  readonly onSelectSession: (sessionId: string) => void;
  /** Creates a session and selects it (header + empty-state actions). */
  readonly onNewSession?: () => void;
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
    // React parity: unnamed sessions keep the generic "Chat" title.
    titleEl.textContent = match?.name ?? 'Chat';
  });
}

/** Interpolated nodes of the dock shell. */
interface DockParts {
  readonly listRoot: TemplateResult;
  readonly titleRoot: TemplateResult;
  readonly area: SessionArea;
  readonly options: ChatSidebarMountOptions;
  readonly newSession: () => void;
  readonly toggleList: () => void;
  readonly showList: Signal<boolean>;
}

/** The dock header action cluster: new session, expand, close. */
function dockActions(options: ChatSidebarMountOptions, onNewSession: () => void): TemplateResult {
  return html`<div class="flex items-center gap-1">
    <button
      type="button"
      class="oc-btn oc-btn--ghost"
      data-testid="chat-dock-new"
      title="New session"
      onclick=${onNewSession}
    >
      ${headerIcon('plus')}
    </button>
    <button
      type="button"
      class="oc-btn oc-btn--ghost"
      data-testid="chat-dock-expand"
      title="Expand to fullscreen"
      onclick=${options.onExpand}
    >
      ${headerIcon('externalLink')}
    </button>
    <button
      type="button"
      class="oc-btn oc-btn--ghost"
      data-testid="chat-dock-close"
      title="Close sidebar"
      onclick=${options.onClose}
    >
      ${headerIcon('close')}
    </button>
  </div>`;
}

/** Builds the dock shell: header (toggle/title/new/expand/close) plus body. */
function dockTemplate(parts: DockParts): TemplateResult {
  const { listRoot, titleRoot, area, options, toggleList, showList } = parts;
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
          title=${computed(() => (showList() ? 'Hide sessions' : 'Show sessions'))}
          onclick=${toggleList}
        >
          <span class=${computed(() => (showList() ? 'oc-chat-dock__icon-hidden' : ''))}>
            ${headerIcon('chevronRight')}
          </span>
          <span class=${computed(() => (showList() ? '' : 'oc-chat-dock__icon-hidden'))}>
            ${headerIcon('chevronLeft')}
          </span>
        </button>
        ${titleRoot}
      </div>
      ${dockActions(options, parts.newSession)}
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
    // Instant-create flow (React opens a NewSessionDialog instead).
    const startNewSession =
      options.onNewSession ??
      createInstantNewSession((id) => {
        area.selected.set(id);
        options.onSelectSession(id);
      });
    const area: SessionArea = createSessionArea({
      initialSessionId: options.initialSessionId,
      onNewSession: startNewSession,
    });
    const sidebar = createChatSidebarView({
      onSelect: (id) => {
        area.selected.set(id);
        options.onSelectSession(id);
      },
      selected: area.selected,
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
      newSession: startNewSession,
      toggleList: () => showList.set(!showList.peek()),
      showList,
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
