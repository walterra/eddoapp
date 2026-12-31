/**
 * Session status panel for non-running chat sessions.
 *
 * Mirrors the React chat_thread.tsx SessionNotRunning block: a state header
 * ("Setup failed" when the session errored or its container state is
 * "error"), a setup-log list (glyph per entry status: ↻ started, ✓
 * completed, ✕ failed) shown while the container starts, on failure, or
 * when any step failed, an error panel when a setupError exists without
 * logs, and a Start/Retry button that disables with "Starting..." while
 * the start mutation is pending. The panel stays hidden while the session
 * loads (the loading status line covers that state, React parity). The
 * thread resource refetches every 500ms (React parity) while starting.
 */

import {
  computed,
  effect,
  effectScope,
  html,
  type Computed,
  type Resource,
  type TemplateResult,
} from '@orditojs/core';

import { cx } from '@orditojs/ui-components';

import type { ChatSession, SetupLogEntry } from '@eddo/core-shared';

import type { ChatThread } from './chat_api';

/** Glyph shown per setup-log entry status. */
const STATUS_GLYPHS: Record<SetupLogEntry['status'], string> = {
  started: '↻',
  completed: '✓',
  failed: '✕',
};

/** Default refetch interval while a start mutation is pending (React parity). */
export const START_POLL_INTERVAL_MS = 500;

/** Display flags of the not-running panel (React computeSessionDisplayFlags). */
export interface StatusFlags {
  /** Header text: "Setup failed" on error, else "Session is <state>". */
  readonly header: string;
  /** True when the session errored (setupError or container state "error"). */
  readonly hasError: boolean;
  /** The session's setup logs, oldest first. */
  readonly logs: readonly SetupLogEntry[];
  /** True when the setup-log list should be shown. */
  readonly showLogs: boolean;
  /** True when the standalone error panel should be shown. */
  readonly showError: boolean;
}

/** True when any setup step failed. */
function hasFailedStep(logs: readonly SetupLogEntry[]): boolean {
  return logs.some((log) => log.status === 'failed');
}

/** True when the setup-log list should be shown (React shouldShowSetupLogs). */
function showSetupLogs(
  containerState: string,
  setupError: string | undefined,
  logs: readonly SetupLogEntry[],
): boolean {
  if (logs.length === 0) return false;
  const hasError = setupError !== undefined || containerState === 'error';
  const starting = containerState === 'creating' || containerState === 'pending';
  return hasError || starting || hasFailedStep(logs);
}

/**
 * Computes the not-running panel display flags from a session.
 *
 * @param session the loaded session, or undefined while loading
 * @return the display flags mirroring React's SessionNotRunning logic
 */
export function statusFlags(session: ChatSession | undefined): StatusFlags {
  const containerState = session === undefined ? '' : session.containerState;
  const setupError = session === undefined ? undefined : session.setupError;
  const logs = session === undefined ? [] : (session.setupLogs ?? []);
  const hasError = setupError !== undefined || containerState === 'error';
  const showLogs = showSetupLogs(containerState, setupError, logs);
  return {
    header: hasError ? 'Setup failed' : `Session is ${containerState}`,
    hasError,
    logs,
    showLogs,
    showError: hasError && !showLogs && setupError !== undefined,
  };
}

/** Options for {@link createSessionStatusView}. */
export interface SessionStatusViewOptions {
  /** Thread resource supplier; called reactively to follow session switches. */
  readonly threadResource: () => Resource<ChatThread>;
  /** Called by the Start/Retry button. */
  readonly onStart: () => void;
  /** True while the start mutation is pending (button label and polling). */
  readonly starting: Computed<boolean>;
  /** Refetch interval while starting; defaults to {@link START_POLL_INTERVAL_MS}. */
  readonly pollIntervalMs?: number;
}

/** Handle for the mounted session status view. */
export interface SessionStatusView {
  /** The rendered panel tree (mount like any template). */
  readonly result: TemplateResult;
  /** "true" while the session is running or still loading. */
  readonly hidden: Computed<string | undefined>;
  /** Tears down effects and the polling interval. Idempotent. */
  dispose(): void;
}

/** Rebuilds the setup-log list items inside the panel container. */
function createLogListEffect(
  container: HTMLElement,
  flags: Computed<StatusFlags>,
): { dispose(): void } {
  let items: TemplateResult[] = [];
  const rebuild = (): void => {
    for (const item of items) item.dispose();
    items = [];
    container.replaceChildren();
    for (const log of flags().logs) {
      const item = html`<div
        class="${cx('oc-session-status__log', `oc-session-status__log--${log.status}`)}"
        data-step="${log.step}"
      >
        <span class="oc-session-status__glyph">${STATUS_GLYPHS[log.status]}</span>
        <span class="oc-session-status__message">${log.message}</span>
        ${log.error === undefined ? '' : html`<span class="oc-session-status__error">${log.error}</span>`}
      </div>`;
      items.push(item);
      for (const node of [...item.fragment.childNodes]) container.appendChild(node);
    }
  };
  const handle = effect(rebuild);
  return { dispose: () => handle.dispose() };
}

/** Reactive display computeds of the status panel. */
interface StatusComputeds {
  hidden: Computed<string | undefined>;
  headerText: Computed<string>;
  logsHidden: Computed<string | undefined>;
  errorHidden: Computed<string | undefined>;
  errorText: Computed<string>;
  startLabel: Computed<string>;
  headerError: Computed<boolean>;
  flags: Computed<StatusFlags>;
}

/** Builds the panel's reactive display state from the thread resource. */
function createStatusComputeds(
  threadResource: () => Resource<ChatThread>,
  starting: Computed<boolean>,
): StatusComputeds {
  const session = computed<ChatSession | undefined>(() => {
    const thread = threadResource();
    return thread().data?.session;
  });
  const flags = computed(() => statusFlags(session()));
  return {
    flags,
    // React renders only LoadingState/ErrorState until the session data
    // lands, so the status panel hides while the thread is still loading.
    hidden: computed(() => {
      const current = session();
      if (current === undefined) return 'true';
      return current.containerState === 'running' ? 'true' : undefined;
    }),
    headerError: computed(() => flags().hasError),
    headerText: computed(() => flags().header),
    logsHidden: computed(() => (flags().showLogs ? undefined : 'true')),
    errorHidden: computed(() => (flags().showError ? undefined : 'true')),
    errorText: computed(() => session()?.setupError ?? ''),
    startLabel: computed(() =>
      starting() ? 'Starting...' : flags().hasError ? 'Retry' : 'Start Session',
    ),
  };
}

/**
 * Runs the start-polling interval while the start mutation is pending.
 *
 * @param threadResource the thread resource supplier
 * @param starting computed pending flag of the start mutation
 * @param intervalMs refetch interval (React parity: 500ms)
 * @return the polling handle to dispose
 */
function createPollingEffect(
  threadResource: () => Resource<ChatThread>,
  starting: Computed<boolean>,
  intervalMs: number,
): { dispose(): void } {
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  const handle = effect(() => {
    const polling = starting();
    if (polling && pollTimer === undefined) {
      pollTimer = setInterval(() => void threadResource().refresh(), intervalMs);
    } else if (!polling && pollTimer !== undefined) {
      clearInterval(pollTimer);
      pollTimer = undefined;
    }
  });
  return {
    dispose: (): void => {
      handle.dispose();
      if (pollTimer !== undefined) clearInterval(pollTimer);
    },
  };
}

/**
 * Creates the not-running status panel bound to a thread resource.
 *
 * @param options thread supplier, start action, and pending state
 * @return status view handle with the rendered panel and teardown
 */
export function createSessionStatusView(options: SessionStatusViewOptions): SessionStatusView {
  const scope = effectScope();
  let result!: TemplateResult;
  let hidden!: Computed<string | undefined>;

  scope.run(() => {
    const statuses = createStatusComputeds(options.threadResource, options.starting);
    hidden = statuses.hidden;

    result = html`<div class="oc-session-status" hidden="${hidden}">
      <div
        class=${computed(() =>
          statuses.headerError()
            ? 'oc-session-status__header oc-session-status__header--error'
            : 'oc-session-status__header',
        )}
        role="alert"
      >
        ${statuses.headerText}
      </div>
      <div class="oc-session-status__logs" hidden="${statuses.logsHidden}"></div>
      <div class="oc-session-status__error" hidden="${statuses.errorHidden}">
        ${statuses.errorText}
      </div>
      <button type="button" class="oc-session-status__start" onclick=${options.onStart}>
        ${statuses.startLabel}
      </button>
    </div>`;

    const logsEl = result.fragment.querySelector('.oc-session-status__logs') as HTMLElement;
    const buttonEl = result.fragment.querySelector(
      '.oc-session-status__start',
    ) as HTMLButtonElement;
    const logList = createLogListEffect(logsEl, statuses.flags);
    const disableButton = effect(() => {
      buttonEl.disabled = options.starting();
    });
    const polling = createPollingEffect(
      options.threadResource,
      options.starting,
      options.pollIntervalMs ?? START_POLL_INTERVAL_MS,
    );

    scope.onDispose(() => {
      logList.dispose();
      disableButton.dispose();
      polling.dispose();
    });
  });

  return { result, hidden, dispose: () => scope.dispose() };
}
