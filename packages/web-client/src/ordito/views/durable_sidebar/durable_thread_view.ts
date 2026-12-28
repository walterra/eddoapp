/**
 * Conversation surface for the ordito durable assistant sidebar: kit
 * messageList with markdown-rendered assistant messages, copy actions, and
 * the kit composer wired to the session's send path.
 *
 * Replaces the React `useExternalStoreRuntime` adapter
 * (the former React runtime provider): the message
 * projection, running, and send-disabled predicates are ported here as pure
 * functions; optimistic user text reconciles by exact projection ID, never
 * by message content. Copy actions replace the old library ActionBar.Copy.
 *
 * The message list renders on the plain, unvirtualized path: no windowed
 * messageList option is wired here, and older history paginates through
 * the Load earlier messages control instead.
 */

import { computed, html, signal, type Signal, type TemplateResult } from '@orditojs/core';
import { composer, cx, messageList, type ChatMessage } from '@orditojs/ui-components';

import type { AssistantConversationMessageDoc } from '@eddo/core-shared';

import { isTerminalAssistantRequest } from './assistant_state';
import type {
  AssistantPendingRequest,
  AssistantSession,
  AssistantSnapshot,
} from './assistant_types';

import { markdownView } from '../../markdown_view';
import { copyToClipboard } from '../table/row_actions';

/** How long the copy button shows its copied feedback. */
const COPY_FEEDBACK_MS = 1_500;

/**
 * Projects server messages plus the optimistic pending user text.
 *
 * Suppresses optimistic text once its stable server projection arrives or
 * the pending request belongs to an earlier conversation.
 *
 * @param messages the server conversation messages
 * @param pending the unresolved pending request, if any
 * @param conversationId the active conversation id
 * @return the thread messages
 */
export function projectThreadMessages(
  messages: readonly AssistantConversationMessageDoc[],
  pending: AssistantPendingRequest | null,
  conversationId?: string,
): ChatMessage[] {
  const result: ChatMessage[] = messages.map((message) => ({
    id: message._id,
    role: message.role,
    content: message.content,
  }));
  if (!pending || messages.some((message) => message._id === pending.projectionIds.user))
    return result;
  if (pending.conversationId && conversationId && pending.conversationId !== conversationId)
    return result;
  result.push({ id: pending.projectionIds.user, role: 'user', content: pending.text });
  return result;
}

/** True when a shared request for the active conversation is still running. */
function sharedRunning(state: AssistantSnapshot): boolean {
  return (state.sharedRequests ?? []).some(
    (request) =>
      request.conversationId === state.conversation?._id &&
      !isTerminalAssistantRequest(request.status),
  );
}

/** True while durable work is visible: local submission, cancellation, or shared request. */
export function isAssistantRunning(state: AssistantSnapshot): boolean {
  return (
    sharedRunning(state) ||
    state.submitting ||
    Boolean(state.cancelling) ||
    Boolean(state.pending && !isTerminalAssistantRequest(state.pending.receipt?.status))
  );
}

/** True while the composer must not send: loading, transport, or blocking states. */
export function isSendDisabled(state: AssistantSnapshot): boolean {
  return (
    state.loading ||
    state.connection !== 'connected' ||
    Boolean(state.pending) ||
    Boolean(state.cancelling) ||
    state.error === 'storage' ||
    state.error === 'unsupported'
  );
}

/** One message's copy button with brief copied feedback. */
function copyButton(message: ChatMessage): TemplateResult {
  const copied = signal<boolean>(false);
  return html`<button
    type="button"
    class="oc-durable__copy rounded p-1 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-700"
    title="Copy message"
    aria-label="Copy message"
    onclick=${(): void => {
      void copyToClipboard(message.content).then((success: boolean): void => {
        if (!success) return;
        copied.set(true);
        setTimeout((): void => copied.set(false), COPY_FEEDBACK_MS);
      });
    }}
    >${computed<string>(() => (copied() ? '✓' : '⧉'))}</button>
  </button>`;
}

/** Renders one thread message: assistant text as markdown, user text plain, both copyable. */
function renderThreadMessage(message: ChatMessage): TemplateResult {
  const body =
    message.role === 'assistant'
      ? markdownView(message.content)
      : html`<span class="oc-durable__user-text">${message.content}</span>`;
  return html`<div
    class=${cx('oc-chat__msg', `oc-chat__msg--${message.role}`)}
    data-message-id=${message.id}
    ><div class="min-w-0 flex-1">${body}</div>${copyButton(message)}</div>
  </div>`;
}

/** The mounted thread surface: message list plus composer. */
export interface DurableThreadView {
  /** The thread area tree (list above composer). */
  readonly result: TemplateResult;
  /** Disposes the kit handles. */
  dispose(): void;
}

/**
 * Builds the thread surface for one session.
 *
 * @param session the assistant session (composer sends through it)
 * @param state the reactive snapshot source
 * @return the thread surface handle
 */
export function createDurableThreadView(
  session: AssistantSession,
  state: Signal<AssistantSnapshot>,
): DurableThreadView {
  const list = messageList({
    messages: computed<readonly ChatMessage[]>((): readonly ChatMessage[] => {
      const snapshot = state();
      return projectThreadMessages(snapshot.messages, snapshot.pending, snapshot.conversation?._id);
    }),
    render: renderThreadMessage,
  });
  const box = composer({
    onSend: (text: string): void => {
      void session.send(text).catch((): void => undefined);
    },
    pending: computed<boolean>(() => isSendDisabled(state())),
    placeholder: 'Message the assistant…',
  });
  return {
    result: html`<div class="flex min-h-0 flex-1 flex-col">
      <div class="flex min-h-0 flex-1 flex-col">${list.result}</div>
      ${box.result}
    </div>`,
    dispose: (): void => {
      list.dispose();
      box.dispose();
    },
  };
}
