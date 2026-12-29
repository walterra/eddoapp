/**
 * ordito thread view for one chat session.
 *
 * Composes the kit's messageList (markdown-rendered assistant messages,
 * kit parts model for thinking/images), the streaming tail fed by the
 * thread's prompt stream buffer, the composer (optimistic send with
 * rollback), and the streamingIndicator. Windowed rendering is opt-in via
 * the `virtual` option (kit #65). Loading, error, and session-not-running
 * states render as bound sections of one template. Older history pages load
 * under ["chat","thread",id,"page",n] keys via listResourceKeys prefix
 * enumeration.
 */

import {
  computed,
  effectScope,
  html,
  listResourceKeys,
  type Computed,
  type Resource,
  type TemplateResult,
} from '@orditojs/core';
import {
  composer,
  cx,
  messageList,
  streamingIndicator,
  type ChatKitHandle,
  type ChatMessage,
  type ChatMessagePart,
  type MessageListVirtualOptions,
} from '@orditojs/ui-components';
import { markdownView } from '../../markdown_view';

import {
  chatThreadPageResource,
  chatThreadResource,
  entriesToChatMessages,
  startSessionMutation,
  type ChatThread,
} from './chat_api';
import { createPromptSession, sendPromptMutation, type PromptSession } from './chat_prompt_stream';
import { virtualListOptions } from './message_estimate';
import { createSessionStatusView } from './session_status_view';

/** Handle for a mounted chat thread view. */
export interface ChatThreadView {
  /** The rendered tree (mount like any template). */
  readonly result: TemplateResult;
  /** Reactive messages including the streaming assistant tail. */
  readonly messages: Computed<readonly ChatMessage[]>;
  /** The thread's prompt session (stream buffer, send, abort). */
  readonly prompt: PromptSession;
  /** Loads the next older history page into the page-key prefix. */
  loadOlderPage(): Promise<void>;
  /** Tears everything down: effects, kits, and the prompt stream. */
  dispose(): void;
}

/** Options for {@link createChatThreadView}. */
export interface ChatThreadViewOptions {
  /** Placeholder shown in the composer textarea. */
  readonly placeholder?: string;
  /**
   * Opt-in virtualized messageList (kit #65). Present: the thread renders
   * windowed with variable-height measurement; omitted: the plain path
   * renders every message. Omit `estimateSize` for the default estimator.
   */
  readonly virtual?: Partial<MessageListVirtualOptions>;
}

/** Merges template parts into one disposable template. */
function composeTemplates(parts: readonly TemplateResult[]): TemplateResult {
  const fragment = document.createDocumentFragment();
  for (const part of parts) {
    for (const node of Array.from(part.fragment.childNodes)) fragment.appendChild(node);
  }
  return { fragment, dispose: () => parts.forEach((part) => part.dispose()) };
}

/** Renders one rich part: thinking details, an image, or markdown text. */
function renderPart(part: ChatMessagePart): TemplateResult {
  switch (part.kind) {
    case 'text':
      return markdownView(part.text);
    case 'thinking':
      return html`
        <details class="oc-chat-view__thinking">
          <summary>Thinking</summary>
          <p>${part.text}</p>
        </details>
      `;
    case 'image':
      return html`<img class="oc-chat-view__image" alt="${part.alt}" src="${part.src}" />`;
    case 'tool':
      return html`
        <details class="oc-chat-view__tool">
          <summary>Tool</summary>
          <pre>${JSON.stringify(part.call)}</pre>
        </details>
      `;
  }
}

/** Renders the parts of one message as a single template. */
function renderParts(parts: readonly ChatMessagePart[]): TemplateResult {
  const bodies = parts.map(renderPart);
  return bodies.length === 1 ? bodies[0] : composeTemplates(bodies);
}

/** Wraps a message body in the kit's role wrapper (messageList parity). */
function wrapThread(role: 'user' | 'assistant', id: string, body: TemplateResult): TemplateResult {
  return html`
    <div class="${cx('oc-chat-view__msg', `oc-chat-view__msg--${role}`)}" data-message-id="${id}">
      ${body}
    </div>
  `;
}

/**
 * Renders one kit message from its parts (#115 model): assistant text as
 * markdown (plus thinking and images), user text as plain text. Custom
 * render survives the kit's default parts renderer because it inserts text
 * parts as plain text; committed assistant text needs markdown.
 *
 * @param msg the kit message to render
 * @return the rendered template, or the plain content string for users
 */
function renderThreadMessage(msg: ChatMessage): TemplateResult | string {
  if (msg.role !== 'assistant') return msg.content;
  if (msg.parts === undefined) return wrapThread('assistant', msg.id, markdownView(msg.content));
  return wrapThread('assistant', msg.id, renderParts(msg.parts));
}

/** Builds the messages source: loaded entries plus the streaming tail. */
function createMessagesSource(
  thread: Resource<ChatThread>,
  prompt: PromptSession,
): {
  readonly messages: Computed<readonly ChatMessage[]>;
} {
  const messages = computed(() => {
    const state = thread();
    const base: readonly ChatMessage[] =
      state.data === undefined ? [] : entriesToChatMessages(state.data.entries);
    const status = prompt.stream.status();
    const streaming = status === 'pending' || status === 'streaming';
    const text = streaming ? prompt.stream.text() : '';
    if (text === '') return base;
    return [...base, { id: 'streaming-reply', role: 'assistant' as const, content: text }];
  });
  return { messages };
}

/** Builds the kit components (list, composer, indicator) for a view. */
function createKits(
  sessionId: string,
  messagesSource: { readonly messages: Computed<readonly ChatMessage[]> },
  prompt: PromptSession,
  options: ChatThreadViewOptions,
): {
  kits: ChatKitHandle[];
  resultNodes: TemplateResult[];
} {
  const sendMutation = sendPromptMutation(prompt, sessionId);
  const busy = computed(() => {
    const status = prompt.stream.status();
    return status === 'pending' || status === 'streaming';
  });
  const list = messageList({
    messages: messagesSource.messages,
    render: renderThreadMessage,
    virtual: virtualListOptions(options.virtual),
  });
  const box = composer({
    onSend: (text) => sendMutation.run({ text }).catch(() => undefined),
    pending: computed(() => busy() || sendMutation.pending()),
    placeholder: options.placeholder ?? 'Send a message…',
  });
  const indicator = streamingIndicator({
    stream: prompt.stream,
    onCancel: () => void prompt.abortPrompt(),
  });
  return {
    kits: [list, indicator, box],
    resultNodes: [list.result, indicator.result, box.result],
  };
}

/** Load/error status labels for the thread area. */
function createLoadStatusSource(thread: Resource<ChatThread>): {
  statusText: Computed<string>;
  statusHidden: Computed<string | undefined>;
} {
  const statusText = computed(() => {
    const state = thread();
    if (state.status === 'pending') return 'Loading session…';
    if (state.status === 'errored' && state.data === undefined) return 'Failed to load session';
    return '';
  });
  return { statusText, statusHidden: computed(() => (statusText() === '' ? 'true' : undefined)) };
}

/** Start-mutation control shared by the session status panel. */
function createStartControl(
  sessionId: string,
  thread: Resource<ChatThread>,
): { starting: Computed<boolean>; onStart: () => void } {
  const startMutation = startSessionMutation();
  return {
    starting: computed(() => startMutation.pending()),
    onStart: () => void startMutation.run(sessionId).then(() => thread.refresh()),
  };
}

/**
 * "true" unless the session runs: React renders SessionNotRunning OR the
 * thread, never both.
 *
 * @param thread the thread resource of the selected session
 * @return computed hidden flag for the thread area
 */
function runningHidden(thread: Resource<ChatThread>): Computed<string | undefined> {
  return computed(() =>
    thread().data?.session?.containerState === 'running' ? undefined : 'true',
  );
}

/** Creates the chat thread view for one session. */
export function createChatThreadView(
  sessionId: string,
  options: ChatThreadViewOptions = {},
): ChatThreadView {
  const scope = effectScope();
  let thread!: Resource<ChatThread>;
  let prompt!: PromptSession;
  let kits: ChatKitHandle[] = [];
  let result!: TemplateResult;
  let messages!: Computed<readonly ChatMessage[]>;

  scope.run(() => {
    thread = chatThreadResource(sessionId);
    prompt = createPromptSession(sessionId);
    const control = createStartControl(sessionId, thread);
    const status = createSessionStatusView({
      threadResource: () => thread,
      onStart: control.onStart,
      starting: control.starting,
    });
    const loading = createLoadStatusSource(thread);
    const threadHidden = runningHidden(thread);
    const messagesSource = createMessagesSource(thread, prompt);
    messages = messagesSource.messages;
    const built = createKits(sessionId, messagesSource, prompt, options);
    kits = built.kits;

    result = html`<div class="oc-chat-view" data-session-id="${sessionId}">
      <div class="oc-chat-view__status" hidden="${loading.statusHidden}">${loading.statusText}</div>
      ${status.result}
      <div class="oc-chat-view__thread" hidden="${threadHidden}">${built.resultNodes}</div>
    </div>`;

    scope.onDispose(() => {
      status.dispose();
      prompt.dispose();
      for (const kit of kits) kit.dispose();
    });
  });

  return {
    result,
    messages,
    prompt,
    loadOlderPage: async () => {
      const page = listResourceKeys(['chat', 'thread', sessionId, 'page']).length;
      await chatThreadPageResource(sessionId, page).refresh();
    },
    dispose: () => scope.dispose(),
  };
}
