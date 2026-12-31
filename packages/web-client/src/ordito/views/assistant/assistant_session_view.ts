/**
 * ordito assistant workspace view: chat session list + assistant panel.
 *
 * Composes the chat sidebar (createChatSidebarView: sessions list from the
 * keyed ["chat","sessions"] resource, new-session button, per-session
 * delete) with the assistant panel. Selecting or creating a session drives
 * the panel's switchSession(id), which re-keys the thread resource and
 * re-hydrates history; the first selection lazily creates the panel.
 *
 * No host mounts this workspace view yet — the exports are the intended
 * composition surface for a future host; do not delete them as dead code.
 */

import {
  effect,
  effectScope,
  html,
  signal,
  type Computed,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';

import { createChatSidebarView, type ChatSidebarView } from '../chat/chat_sidebar_view';
import { createAssistantPanel, type AssistantPanelView } from './assistant_panel_view';

/** Options for {@link createAssistantWorkspaceView}. */
export interface AssistantWorkspaceViewOptions {
  /** Session selected on mount, when one should be open immediately. */
  readonly initialSessionId?: string;
  /** Injectable fetch seam forwarded to the assistant panel. */
  readonly fetchImpl?: typeof fetch;
}

/** Handle for the mounted assistant workspace view. */
export interface AssistantWorkspaceView {
  /** The rendered tree (mount like any template). */
  readonly result: TemplateResult;
  /** The currently selected session, undefined before the first selection. */
  readonly selectedSessionId: Computed<string | undefined>;
  /** Selects a session (same action the sidebar's select buttons drive). */
  selectSession(sessionId: string): void;
  /** Tears everything down: sidebar, panel, effects. Idempotent. */
  dispose(): void;
}

/**
 * Drives the panel from the selection signal: mounts the panel on the first
 * selection, switches it on later ones, and toggles the empty hint.
 *
 * @param selected the selection signal
 * @param panelEl the DOM host for the panel's rendered nodes
 * @param emptyEl the empty-hint element toggled by selection
 * @param options workspace options (fetch seam)
 * @return the driver handle: panel accessor and teardown
 */
function createSelectionDriver(
  selected: Signal<string | undefined>,
  panelEl: HTMLElement,
  emptyEl: HTMLElement,
  options: AssistantWorkspaceViewOptions,
): { getPanel(): AssistantPanelView | undefined; dispose(): void } {
  const panelScope = effectScope();
  let panel: AssistantPanelView | undefined;

  effect(() => {
    if (selected() === undefined) emptyEl.setAttribute('hidden', '');
    else emptyEl.removeAttribute('hidden');
    const id = selected();
    if (id === undefined) return;
    if (panel === undefined) {
      panel = panelScope.run(() =>
        createAssistantPanel({ sessionId: id, fetchImpl: options.fetchImpl }),
      );
      for (const node of Array.from(panel.result.fragment.childNodes)) {
        panelEl.appendChild(node);
      }
    } else if (panel.currentSessionId.peek() !== id) {
      panel.switchSession(id);
    }
  });

  return {
    getPanel: () => panel,
    dispose: () => panelScope.dispose(),
  };
}

/**
 * Creates the assistant workspace (session sidebar + panel).
 *
 * @param options initial session and fetch seam
 * @return workspace handle with selection state and teardown
 */
export function createAssistantWorkspaceView(
  options: AssistantWorkspaceViewOptions = {},
): AssistantWorkspaceView {
  const selected = signal<string | undefined>(options.initialSessionId);
  const scope = effectScope();
  let sidebar: ChatSidebarView;
  let result!: TemplateResult;

  scope.run(() => {
    sidebar = createChatSidebarView({ onSelect: (id) => selected.set(id) });
    const panelRoot = html`<div class="oc-assistant-workspace__panel"></div>`;
    const emptyRoot = html`<p class="oc-assistant-workspace__empty">Select or create a session</p>`;
    const panelEl = panelRoot.fragment.querySelector(
      '.oc-assistant-workspace__panel',
    )! as HTMLElement;
    const emptyEl = emptyRoot.fragment.querySelector(
      '.oc-assistant-workspace__empty',
    )! as HTMLElement;
    const driver = createSelectionDriver(selected, panelEl, emptyEl, options);

    result = html`<div class="oc-assistant-workspace">
      ${sidebar.result}${emptyRoot}${panelRoot}
    </div>`;

    scope.onDispose(() => {
      driver.getPanel()?.dispose();
      driver.dispose();
      sidebar.dispose();
    });
  });

  return {
    result,
    selectedSessionId: selected,
    selectSession: (sessionId: string) => selected.set(sessionId),
    dispose: () => scope.dispose(),
  };
}
