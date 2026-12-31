/**
 * The ordito durable assistant sidebar: docked chrome, view factory, and
 * the mount bridge for the host layout.
 *
 * Port of the former React assistant panel/sidebar cluster and its
 * visibility hook. The sidebar
 * docks beside editable todo content (capped at 480px and 45% of the
 * viewport) with no overlay, backdrop, or focus trap: Escape inside the
 * sidebar and the close control dismiss it, closing restores focus to the
 * previous control and stops read-only subscriptions — never accepted
 * execution. Visibility starts closed and resets when the authenticated
 * account changes; the host toggle drives the same visibility singleton.
 */

import {
  computed,
  effect,
  html,
  mount as mountTemplate,
  type Computed,
  type TemplateResult,
} from '@orditojs/core';

import type { AssistantConnection, AssistantSession } from './assistant_types';

import { authState, type AuthState } from '../auth/auth_state';

import {
  createDurableAssistantSession,
  createSnapshotSource,
  type DurableSessionOptions,
  type SnapshotSource,
} from './durable_sidebar_session';
import { durableSidebar } from './durable_sidebar_state';
import { createDurableStatusView } from './durable_status_view';
import { createDurableThreadView } from './durable_thread_view';

/** Header labels per transport connection state. */
const CONNECTION_LABELS: Record<AssistantConnection, string> = {
  connecting: 'Connecting',
  connected: 'Live',
  reconnecting: 'Reconnecting',
  blocked: 'Access required',
};

/** How the sidebar opens its session; tests inject a fake. */
export type DurableSessionFactory = (options: DurableSessionOptions) => AssistantSession;

/** Options for {@link createDurableSidebarView}. */
export interface DurableSidebarViewOptions extends DurableSessionOptions {
  /** Session factory seam; defaults to the real controller composition. */
  readonly createSession?: DurableSessionFactory;
  /** Signs the user out (unauthorized recovery path). */
  readonly onSignIn?: () => void;
}

/** The mounted sidebar view handle. */
export interface DurableSidebarView {
  /** The rendered aside (mount like any template). */
  readonly result: TemplateResult;
  /** Stops the session and disposes every surface. Idempotent. */
  dispose(): void;
}

/** The sidebar header: title, connection state, close control. */
function sidebarHeader(state: Computed<AssistantConnection>): TemplateResult {
  return html`<header
    class="flex items-start justify-between gap-3 border-b border-neutral-200 px-3 py-3 dark:border-neutral-700"
  >
    <div>
      <h2
        class="text-sm font-semibold text-neutral-900 dark:text-neutral-100"
        id="durable-assistant-heading"
      >
        Assistant
      </h2>
      <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
        Shared with Telegram · Type /new for a fresh chat
      </p>
    </div>
    <div class="flex items-center gap-2">
      <span
        aria-live="polite"
        class="text-xs text-neutral-500 dark:text-neutral-400"
        data-testid="durable-connection"
        >${computed<string>(() => CONNECTION_LABELS[state()])}</span
      >
      <button
        type="button"
        aria-label="Close assistant"
        title="Close assistant (Escape)"
        class="rounded p-1 text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-700"
        data-testid="durable-close"
        onclick=${(): void => durableSidebar.close()}
      >
        ✕
      </button>
    </div>
  </header>`;
}

/** The "load earlier messages" pagination control. */
function loadOlderButton(
  state: () => { nextCursor: string | null; loadingOlder: boolean },
  onLoadOlder: () => void,
): TemplateResult {
  return html`<button
    type="button"
    class="px-3 py-2 text-xs font-medium text-primary-700 hover:bg-neutral-100 disabled:opacity-50 dark:text-primary-300 dark:hover:bg-neutral-700"
    data-testid="durable-load-older"
    hidden=${computed<string | undefined>(() => (state().nextCursor ? undefined : 'true'))}
    disabled=${computed<string | undefined>(() => (state().loadingOlder ? 'true' : undefined))}
    onclick=${(): void => {
      if (state().nextCursor) onLoadOlder();
    }}
    >${computed<string>(() =>
      state().loadingOlder ? 'Loading earlier messages…' : 'Load earlier messages',
    )}</button>
  </button>`;
}

/** The initial loading skeleton (history snapshot in flight). */
function loadingSkeleton(state: () => boolean): TemplateResult {
  return html`<div
    aria-label="Loading assistant history"
    class=${computed<string>(() =>
      state() ? 'flex-1 space-y-4 p-4' : 'hidden flex-1 space-y-4 p-4',
    )}
    role="status"
    data-testid="durable-loading"
  >
    <div class="space-y-2">
      <div class="h-3 w-3/4 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700"></div>
      <div class="h-3 w-1/2 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700"></div>
    </div>
    <div class="space-y-2">
      <div class="h-3 w-3/4 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700"></div>
      <div class="h-3 w-1/2 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700"></div>
    </div>
    <div class="space-y-2">
      <div class="h-3 w-3/4 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700"></div>
      <div class="h-3 w-1/2 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700"></div>
    </div>
  </div>`;
}

/**
 * Creates the sidebar view for one authenticated account.
 *
 * @param options the account-scoped session inputs and seams
 * @return the sidebar view handle
 */
export function createDurableSidebarView(options: DurableSidebarViewOptions): DurableSidebarView {
  const session = options.createSession
    ? options.createSession(options)
    : createDurableAssistantSession(options);
  const snapshot: SnapshotSource = createSnapshotSource(session);
  const thread = createDurableThreadView(session, snapshot.value);
  const status = createDurableStatusView({
    state: snapshot.value,
    session,
    onSignIn: options.onSignIn ?? ((): void => undefined),
  });
  session.start();

  const connection = computed<AssistantConnection>(() => snapshot.value().connection);
  const loading = (): boolean => snapshot.value().loading;

  const result = html`<aside
    id="shared-assistant-sidebar"
    aria-labelledby="durable-assistant-heading"
    class="flex h-full w-[min(480px,45vw)] min-w-0 shrink-0 flex-col border-l border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800"
    data-testid="durable-sidebar"
    onkeydown=${(event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      durableSidebar.close();
    }}
    >${sidebarHeader(connection)}${status.result}
    ${loadOlderButton(
      () => {
        const state = snapshot.value();
        return { nextCursor: state.nextCursor, loadingOlder: state.loadingOlder };
      },
      (): void => void session.loadOlder(),
    )}
    <div
      class=${computed<string>(() => {
        const hiddenNow = loading() || snapshot.value().connection === 'blocked';
        return hiddenNow ? 'hidden min-h-0 flex-1 flex-col' : 'flex min-h-0 flex-1 flex-col';
      })}
      >${thread.result}</div>
    ${loadingSkeleton(loading)}</aside>
  </aside>`;

  return {
    result,
    dispose: (): void => {
      session.stop();
      thread.dispose();
      snapshot.dispose();
    },
  };
}

/** Options for {@link mountDurableSidebar}. */
export interface MountDurableSidebarOptions {
  /** Auth state to observe; defaults to the module singleton. */
  readonly auth?: AuthState;
  /** Session factory seam forwarded to the view. */
  readonly createSession?: DurableSessionFactory;
  /** Storage seam forwarded to the session. */
  readonly storage?: Storage;
  /** Signs the user out (unauthorized recovery path). */
  readonly onSignIn?: () => void;
}

/**
 * Mounts the durable sidebar bridge into a host layout element.
 *
 * The bridge owns the open/closed lifecycle: it renders nothing while
 * closed or logged out, creates and starts the account-scoped session on
 * open, tears it down (stopping read-only subscriptions only) on close,
 * restores focus to the control that opened it, and resets visibility when
 * the authenticated account changes.
 *
 * @param host the host layout element the sidebar renders into
 * @param options auth/session seams
 * @return the full teardown
 */
export function mountDurableSidebar(
  host: HTMLElement,
  options: MountDurableSidebarOptions = {},
): () => void {
  const auth = options.auth ?? authState;
  let view: DurableSidebarView | undefined;
  let mountDispose: (() => void) | undefined;
  let mountedUsername: string | undefined;
  let previousFocus: HTMLElement | null = null;

  /** Tears the mounted view down and restores focus to the opener. */
  function teardown(): void {
    view?.dispose();
    view = undefined;
    mountDispose?.();
    mountDispose = undefined;
    mountedUsername = undefined;
    host.textContent = '';
    if (previousFocus?.isConnected) previousFocus.focus();
    previousFocus = null;
  }

  const effectRef = effect((): void => {
    const token = auth.token();
    const username = token?.username;
    if (username !== mountedUsername && mountedUsername !== undefined) {
      // Account change (including logout): reset visibility and tear down.
      teardown();
      durableSidebar.close();
      return;
    }
    if (!token || !durableSidebar.open()) {
      teardown();
      return;
    }
    // Re-key on username change only: a token refresh under the same
    // username keeps the mounted session until it is reopened (React
    // re-created the session on token change as well).
    if (view !== undefined) return;
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    view = createDurableSidebarView({
      username: token.username,
      token: token.token,
      storage: options.storage,
      createSession: options.createSession,
      onSignIn: options.onSignIn,
    });
    mountedUsername = username;
    host.textContent = '';
    mountDispose = mountTemplate(view.result, host);
  });

  return (): void => {
    effectRef.dispose();
    teardown();
  };
}
