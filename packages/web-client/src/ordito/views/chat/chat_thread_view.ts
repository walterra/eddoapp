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
  type ThreadMessage,
} from './chat_api';
import { createPromptSession, sendPromptMutation, type PromptSession } from './chat_prompt_stream';
import { createSessionStatusView } from './session_status_view';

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

/** Merges template parts into one disposable template. */
function composeTemplates(parts: readonly TemplateResult[]): TemplateResult {
  const fragment = document.createDocumentFragment();
  for (const part of parts) {
    for (const node of Array.from(part.fragment.childNodes)) fragment.appendChild(node);
  }
  return { fragment, dispose: () => parts.forEach((part) => part.dispose()) };
}

/** Builds the rich assistant render: thinking, images, then markdown text. */
function assistantBody(rich: ThreadMessage | undefined, msg: ChatMessage): TemplateResult {
  const parts: TemplateResult[] = [];
  if (rich?.thinking !== undefined && rich.thinking !== '') {
    parts.push(html`
      <details class="oc-chat-view__thinking">
        <summary>Thinking</summary>
        <p>${rich.thinking}</p>
      </details>
    `);
  }
  for (const src of rich?.images ?? []) {
    parts.push(html`<img class="oc-chat-view__image" alt="Attached image" src="${src}" />`);
  }
  parts.push(markdownView(msg.content));
  const wrapper = html`
    <div class="oc-chat-view__msg oc-chat-view__msg--assistant" data-message-id="${msg.id}">
      ${composeTemplates(parts)}
    </div>
  `;
  return wrapper;
}

/**
 * Renders one kit message: assistant text as markdown (plus thinking and
 * images when the entry carries them), user text as text.
 */
function createRenderMessage(
  richMessages: Computed<readonly ThreadMessage[]>,
): (msg: ChatMessage) => TemplateResult | string {
  return (msg) => {
    if (msg.role !== 'assistant') return msg.content;
    const rich = richMessages().find((candidate) => candidate.id === msg.id);
    return assistantBody(rich, msg);
  };
}

/** Combined messages source: rich entries (thinking/images) plus kit messages. */
type MessagesSource = {
  rich: Computed<readonly ThreadMessage[]>;
  messages: Computed<readonly ChatMessage[]>;
};

/** Builds the messages source: loaded entries plus the streaming tail. */
function createMessagesSource(thread: Resource<ChatThread>, prompt: PromptSession): MessagesSource {
  const rich = computed(() => {
    const state = thread();
    return state.data === undefined ? [] : entriesToThreadMessages(state.data.entries);
  });
  const messages = computed(() => {
    const base: readonly ChatMessage[] = rich().map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
    }));
    const status = prompt.stream.status();
    const streaming = status === 'pending' || status === 'streaming';
    const text = streaming ? prompt.stream.text() : '';
    if (text === '') return base;
    return [...base, { id: 'streaming-reply', role: 'assistant' as const, content: text }];
  });
  return { rich, messages };
}

/** Builds the kit components (list, composer, indicator) for a view. */
function createKits(
  sessionId: string,
  messagesSource: MessagesSource,
  prompt: PromptSession,
  options: ChatThreadViewOptions,
): {
  kits: KitHandle[];
  resultNodes: TemplateResult[];
} {
  const sendMutation = sendPromptMutation(prompt, sessionId);
  const busy = computed(() => {
    const status = prompt.stream.status();
    return status === 'pending' || status === 'streaming';
  });
  const list = messageList({
    messages: messagesSource.messages,
    render: createRenderMessage(messagesSource.rich),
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
    const control = createStartControl(sessionId, thread);
    const status = createSessionStatusView({
      threadResource: () => thread,
      onStart: control.onStart,
      starting: control.starting,
    });
    const loading = createLoadStatusSource(thread);
    const threadHidden = computed(() => status.hidden());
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
