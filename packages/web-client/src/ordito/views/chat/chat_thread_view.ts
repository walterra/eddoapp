/**
 * ordito thread view for one chat session.
 *
 * Composes the kit's messageList (markdown-rendered assistant messages),
 * the streaming tail fed by the thread's prompt stream buffer, the composer
 * (optimistic send with rollback), and the streamingIndicator. Loading,
 * error, and session-not-running states render as bound sections of one
 * template. Older history pages load under ["chat","thread",id,"page",n]
 * keys via listResourceKeys prefix enumeration.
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
  messageList,
  streamingIndicator,
  type ChatMessage,
} from '@orditojs/ui-components';
import { markdownView } from '../../markdown_view';

import {
  chatThreadPageResource,
  chatThreadResource,
  entriesToThreadMessages,
  startSessionMutation,
  type ChatThread,
} from './chat_api';
import { createPromptSession, sendPromptMutation, type PromptSession } from './chat_prompt_stream';

/**
 * Structural stand-in for the kit's unexported handle type
 * ({@link ChatKitHandle} upstream); every kit component satisfies it.
 */
interface KitHandle {
  readonly result: TemplateResult;
  dispose(): void;
}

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
}

/** Renders one kit message: assistant text as markdown, user text as text. */
function renderMessage(msg: ChatMessage): TemplateResult | string {
  if (msg.role !== 'assistant') return msg.content;
  const body = markdownView(msg.content);
  return html`<div
    class="oc-chat-view__msg oc-chat-view__msg--assistant"
    data-message-id="${msg.id}"
  >
    ${body}
  </div>`;
}

/** Builds the messages source: loaded entries plus the streaming tail. */
function createMessagesSource(
  thread: Resource<ChatThread>,
  prompt: PromptSession,
): Computed<readonly ChatMessage[]> {
  return computed(() => {
    const state = thread();
    const base = state.data === undefined ? [] : entriesToThreadMessages(state.data.entries);
    const status = prompt.stream.status();
    const streaming = status === 'pending' || status === 'streaming';
    const text = streaming ? prompt.stream.text() : '';
    if (text === '') return base;
    return [...base, { id: 'streaming-reply', role: 'assistant', content: text }];
  });
}

/** Builds the section visibility labels for loading/error/panel states. */
function createStatusSource(thread: Resource<ChatThread>) {
  const statusText = computed(() => {
    const state = thread();
    if (state.status === 'pending') return 'Loading session…';
    if (state.status === 'errored' && state.data === undefined) return 'Failed to load session';
    return '';
  });
  const statusHidden = computed(() => (statusText() === '' ? 'true' : undefined));
  const panelText = computed(() => {
    const state = thread();
    const containerState = state.data?.session.containerState;
    return containerState !== undefined && containerState !== 'running'
      ? `Session is ${containerState}`
      : '';
  });
  const panelHidden = computed(() => (panelText() === '' ? 'true' : undefined));
  const threadHidden = computed(() => (panelText() === '' ? undefined : 'true'));
  return { statusText, statusHidden, panelText, panelHidden, threadHidden };
}

/** Builds the kit components (list, composer, indicator) for a view. */
function createKits(
  sessionId: string,
  thread: Resource<ChatThread>,
  prompt: PromptSession,
  options: ChatThreadViewOptions,
): {
  messages: Computed<readonly ChatMessage[]>;
  kits: KitHandle[];
  resultNodes: TemplateResult[];
} {
  const sendMutation = sendPromptMutation(prompt, sessionId);
  const busy = computed(() => {
    const status = prompt.stream.status();
    return status === 'pending' || status === 'streaming';
  });
  const messages = createMessagesSource(thread, prompt);
  const list = messageList({ messages, render: renderMessage });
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
    messages,
    kits: [list, indicator, box],
    resultNodes: [list.result, indicator.result, box.result],
  };
}

/** Creates the chat thread view for one session. */
export function createChatThreadView(
  sessionId: string,
  options: ChatThreadViewOptions = {},
): ChatThreadView {
  const scope = effectScope();
  let thread!: Resource<ChatThread>;
  let prompt!: PromptSession;
  let kits: KitHandle[] = [];
  let result!: TemplateResult;
  let messages!: Computed<readonly ChatMessage[]>;

  scope.run(() => {
    thread = chatThreadResource(sessionId);
    prompt = createPromptSession(sessionId);
    const startMutation = startSessionMutation();
    const statuses = createStatusSource(thread);
    const built = createKits(sessionId, thread, prompt, options);
    kits = built.kits;
    messages = built.messages;

    const startSession = (): void => {
      void startMutation.run(sessionId).then(() => thread.refresh());
    };

    result = html`<div class="oc-chat-view" data-session-id="${sessionId}">
      <div class="oc-chat-view__status" hidden="${statuses.statusHidden}">
        ${statuses.statusText}
      </div>
      <div class="oc-chat-view__panel" hidden="${statuses.panelHidden}">
        <span>${statuses.panelText}</span>
        <button type="button" onclick=${startSession}>Start session</button>
      </div>
      <div class="oc-chat-view__thread" hidden="${statuses.threadHidden}">${built.resultNodes}</div>
    </div>`;

    scope.onDispose(() => {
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
