/**
 * Status surface for the ordito durable assistant sidebar.
 *
 * Port of components/assistant/assistant_status.tsx: the error notice
 * (distinguishing host-availability errors, transport connection state lives
 * in the header), the pending-request notice with its label/description and
 * the Check / retry, Cancel request, Retry cancellation, and Dismiss notice
 * actions, and the shared-requests notice for work from other conversations
 * and browsers. All actions drive the existing session controllers; nothing
 * here replays mutations automatically.
 */

import { computed, html, type Signal, type TemplateResult } from '@orditojs/core';

import type { AssistantRequestState } from '@eddo/core-shared';

import { isTerminalAssistantRequest } from '../../../components/assistant/assistant_state';
import type {
  AssistantErrorCode,
  AssistantSession,
  AssistantSnapshot,
} from '../../../components/assistant/assistant_types';

/** Human-readable messages per transport/session error code. */
const ERROR_MESSAGES: Record<AssistantErrorCode, string> = {
  unauthorized: 'Sign in again to use the assistant.',
  forbidden: 'Assistant access is unavailable. Check your account and MCP integration settings.',
  invalid_request: 'The message could not be accepted. Check its length before continuing.',
  request_conflict: 'Request identity conflict. Review the conversation before continuing.',
  rate_limited: 'Request limit reached. Reconnection will respect the server delay.',
  unavailable: 'Assistant service unavailable. Accepted work may still be running.',
  network: 'Connection interrupted. Pending work is unchanged.',
  protocol: 'Unexpected server response. Refresh history before continuing.',
  storage: 'Pending request recovery is unavailable. Enable browser storage before sending.',
  unsupported: 'A secure browser context is required. Use HTTPS or localhost to send messages.',
};

/** Labels per durable request state. */
const STATE_LABELS: Record<AssistantRequestState, string> = {
  queued: 'Queued',
  working: 'Working',
  delivering: 'Preparing reply',
  projecting: 'Saving conversation',
  completed: 'Completed',
  failed: 'Request failed',
  aborted: 'Request stopped',
};

const BUTTON_CLASS =
  'rounded px-2 py-1 text-xs font-medium text-primary-700 hover:bg-primary-50 disabled:cursor-wait disabled:opacity-50 dark:text-primary-300 dark:hover:bg-neutral-700';

/** Options for {@link createDurableStatusView}. */
export interface DurableStatusViewOptions {
  /** Reactive snapshot source. */
  readonly state: Signal<AssistantSnapshot>;
  /** The session whose actions the notices drive. */
  readonly session: AssistantSession;
  /** Signs the user out (unauthorized recovery path). */
  readonly onSignIn: () => void;
}

/** The error notice with its recovery action. */
function errorNotice(error: AssistantErrorCode, options: DurableStatusViewOptions): TemplateResult {
  return html`<div class="flex items-start justify-between gap-2" role="alert">
    <span>${ERROR_MESSAGES[error]}</span>
    <button
      class=${BUTTON_CLASS}
      type="button"
      onclick=${(): void => {
        if (error === 'unauthorized') options.onSignIn();
        else void options.session.refresh();
      }}
    >
      ${error === 'unauthorized' ? 'Sign in' : 'Refresh'}
    </button>
  </div>`;
}

/** The pending notice's status label. */
function pendingLabel(state: AssistantSnapshot): string {
  if (state.cancelling) return 'Cancelling…';
  const status = state.pending?.receipt?.status;
  if (status && isTerminalAssistantRequest(status)) return STATE_LABELS[status];
  if (state.pending?.cancelRequested) return 'Cancellation pending';
  if (state.submitting) return 'Sending…';
  return status ? STATE_LABELS[status] : 'Awaiting confirmation';
}

/** The pending notice's guidance line. */
function pendingDescription(state: AssistantSnapshot): string {
  const status = state.pending?.receipt?.status;
  if (status === 'failed' || status === 'aborted')
    return 'Review task state before repeating mutations.';
  if (isTerminalAssistantRequest(status))
    return 'Refresh or load earlier messages to locate this reply.';
  if (state.pending?.cancelRequested)
    return 'Retry cancellation to confirm it. Do not resend the message.';
  return 'Closing this sidebar does not stop work. Cancelling cannot undo completed tool actions.';
}

/** The Cancel request / Retry cancellation action. */
function cancelAction(
  snapshot: AssistantSnapshot,
  options: DurableStatusViewOptions,
): TemplateResult {
  const cancelling = (): boolean => Boolean(options.state().cancelling);
  const label = cancelling()
    ? 'Cancelling…'
    : snapshot.pending?.cancelRequested
      ? 'Retry cancellation'
      : 'Cancel request';
  return html`<button
    class=${BUTTON_CLASS}
    type="button"
    disabled=${computed<string | undefined>(() => (cancelling() ? 'true' : undefined))}
    onclick=${(): void => void options.session.cancel()}
    >${label}</button>
  </button>`;
}

/** The Check status / retry admission action. */
function retryAction(
  snapshot: AssistantSnapshot,
  options: DurableStatusViewOptions,
): TemplateResult {
  const cancelling = (): boolean => Boolean(options.state().cancelling);
  return html`<button
    class=${BUTTON_CLASS}
    type="button"
    disabled=${computed<string | undefined>(() =>
      options.state().submitting || cancelling() ? 'true' : undefined,
    )}
    onclick=${(): void => void options.session.retry()}
    >${snapshot.pending?.receipt ? 'Check status' : 'Check / retry same request'}</button>
  </button>`;
}

/** The pending notice's action row. */
function pendingActions(
  snapshot: AssistantSnapshot,
  options: DurableStatusViewOptions,
): TemplateResult {
  if (isTerminalAssistantRequest(snapshot.pending?.receipt?.status))
    return html`<button
      class=${BUTTON_CLASS}
      type="button"
      disabled=${computed<string | undefined>(() =>
        options.state().cancelling ? 'true' : undefined,
      )}
      onclick=${(): void => options.session.dismiss()}
      >Dismiss notice</button>
    </button>`;
  return html`<div class="flex items-center gap-1">
    ${snapshot.pending?.cancelRequested ? '' : retryAction(snapshot, options)}
    ${cancelAction(snapshot, options)}
  </div>`;
}

/** The pending-request notice. */
function pendingNotice(
  state: AssistantSnapshot,
  options: DurableStatusViewOptions,
): TemplateResult {
  const earlier =
    state.pending?.conversationId &&
    state.conversation &&
    state.pending.conversationId !== state.conversation._id;
  return html`<div class="space-y-1" role="status">
    <div class="flex items-center justify-between gap-2">
      <span class="font-medium">${pendingLabel(state)}</span>
      ${pendingActions(state, options)}
    </div>
    <p>${pendingDescription(state)}</p>
    ${earlier ? html`<p>This request belongs to an earlier conversation.</p>` : ''}
  </div>`;
}

/** The shared-requests notice (other conversations, Telegram, other browsers). */
function sharedNotice(state: AssistantSnapshot): TemplateResult | undefined {
  const requests = (state.sharedRequests ?? []).filter(
    (request) => request.requestId !== state.pending?.receipt?.requestId,
  );
  if (requests.length === 0 && !state.sharedHasMore) return undefined;
  const phases = [...new Set(requests.map((request) => STATE_LABELS[request.status]))].join(' · ');
  const earlier = requests.filter(
    (request) => request.conversationId !== state.conversation?._id,
  ).length;
  return html`<div role="status">
    ${requests.length > 0 ? html`<p>${requests.length} shared request${requests.length === 1 ? '' : 's'} in progress.</p>` : ''}
    ${requests.length > 0 ? html`<p>${phases}</p>` : ''}
    ${earlier > 0 ? html`<p>${earlier} in an earlier conversation.</p>` : ''}
    ${state.sharedHasMore ? html`<p>Checking additional shared work…</p>` : ''}
  </div>`;
}

/** Builds the visible notices for one snapshot. */
function notices(state: AssistantSnapshot, options: DurableStatusViewOptions): TemplateResult[] {
  const result: TemplateResult[] = [];
  if (state.error) result.push(errorNotice(state.error, options));
  if (state.pending) result.push(pendingNotice(state, options));
  const shared = sharedNotice(state);
  if (shared) result.push(shared);
  return result;
}

/** The status surface handle. */
export interface DurableStatusView {
  /** The status tree (hidden while no notice applies). */
  readonly result: TemplateResult;
  /** Disposes owned templates. */
  dispose(): void;
}

/**
 * Creates the status surface for one session.
 *
 * @param options the snapshot source, session, and sign-in hook
 * @return the status surface handle
 */
export function createDurableStatusView(options: DurableStatusViewOptions): DurableStatusView {
  return {
    result: html`<div
      class="space-y-2 border-b border-neutral-200 px-3 py-2 text-xs text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
      data-testid="durable-status"
      hidden=${computed<string | undefined>(() =>
        notices(options.state(), options).length === 0 ? 'true' : undefined,
      )}
      >${computed<readonly TemplateResult[]>((): readonly TemplateResult[] =>
        notices(options.state(), options),
      )}</div>
    </div>`,
    dispose: (): undefined => undefined,
  };
}
