/**
 * ordito assistant panel view.
 *
 * Composes the prompt transport (assistant_stream.ts) with the chat kit from
 * @orditojs/ui-components: `messageList` for committed messages, `composer`
 * for input, `streamingIndicator` with cancel, and `toolCard` for tool
 * calls. Thread state follows core's conversation-state recipe (stream.ts
 * module docs): the user message appends optimistically, the `stream()`
 * buffer grows the live assistant reply, and `message_end` commits the
 * final message into the thread signal. Live assistant text renders as
 * markdown through the stream renderer (stable prefix DOM); committed
 * messages render through the cached markdown path.
 */

import type { Computed, Signal, Stream, TemplateResult } from '@orditojs/core';
import { computed, effect, html, signal } from '@orditojs/core';
import type { StreamRenderer } from '@orditojs/markdown';
import {
  composer,
  messageList,
  streamingIndicator,
  toolCard,
  type ChatMessage,
} from '@orditojs/ui-components';

import { createChatMarkdownRenderer, markdownView } from '../../markdown_view';

import {
  createAssistantPrompt,
  type AssistantPrompt,
  type AssistantPromptEvent,
} from './assistant_stream';

/** Tool lifecycle states (mirrors the chat kit's ToolStatus). */
type ToolStatus = 'running' | 'done' | 'errored';

/** A chat-kit component handle: rendered result plus teardown. */
interface ChatKitHandle {
  result: TemplateResult;
  dispose(): void;
}

/** One committed panel entry: a chat message or a tool-call card. */
export type PanelEntry =
  | { kind: 'user' | 'assistant'; id: string; content: string }
  | {
      kind: 'tool';
      id: string;
      name: string;
      args: unknown;
      result: unknown;
      status: ToolStatus;
    };

/** Options for {@link createAssistantPanel}. */
export interface AssistantPanelOptions {
  /** Chat session the panel talks to (container already running). */
  sessionId: string;
  /** Injectable fetch seam forwarded to the prompt transport. */
  fetchImpl?: typeof fetch;
}

/** The assistant panel handle: rendered tree plus imperative surface. */
export interface AssistantPanelView {
  /** The rendered panel tree (mount like any TemplateResult). */
  readonly result: TemplateResult;
  /** Send a prompt through the composer pipeline. */
  send(text: string): Promise<void>;
  /** Cancel the in-flight request and drop partial live text. */
  cancel(): Promise<void>;
  /** Tear everything down. Idempotent. */
  dispose(): void;
}

/* --- pi-coding-agent message payloads ------------------------------------ */

/** A message payload as streamed by the prompt SSE feed. */
interface PiMessagePayload {
  role: string;
  content?: unknown;
  toolCallId?: string;
  isError?: boolean;
}

/** Joins the text blocks of a message payload. */
function textOf(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .filter((block): block is { type: 'text'; text: string } => {
      const candidate = block as { type?: unknown; text?: unknown };
      return candidate.type === 'text' && typeof candidate.text === 'string';
    })
    .map((block) => block.text)
    .join('\n');
}

/** Extracts toolCall blocks from a message payload. */
function toolCallsOf(content: unknown): Array<{ id: string; name: string; args: unknown }> {
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => {
    const candidate = block as { type?: unknown; id?: unknown; name?: unknown };
    if (candidate.type !== 'toolCall' || typeof candidate.id !== 'string') return [];
    return [{ id: candidate.id, name: String(candidate.name ?? ''), args: block }];
  });
}

/** Narrows an event payload into a PiMessagePayload, or null. */
function asPayload(value: unknown): PiMessagePayload | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as { role?: unknown };
  return typeof candidate.role === 'string' ? (value as PiMessagePayload) : null;
}

/* --- thread state ---------------------------------------------------------- */

/** Tool entry type guard. */
function isToolEntry(entry: PanelEntry): entry is Extract<PanelEntry, { kind: 'tool' }> {
  return entry.kind === 'tool';
}

/** Committed thread presentation state and SSE-event projection. */
interface PanelState {
  entries: Signal<readonly PanelEntry[]>;
  failure: Signal<string | null>;
  commitTick: Signal<number>;
  /** Advances the committed offset after a commit or cancel. */
  commit: () => void;
  handleEvent: (event: AssistantPromptEvent) => void;
}

/** message_end projection: commits assistant/toolResult messages into entries. */
interface EntryProjector {
  applyMessageEnd: (message: unknown) => void;
}

/**
 * Projects message_end payloads into entries: assistant messages commit
 * their text and toolCall blocks; toolResult messages resolve the matching
 * tool card with its result.
 *
 * @param entries the thread entries signal
 * @param nextId stable entry-id source
 * @return the message_end projector
 */
function createEntryProjector(
  entries: Signal<readonly PanelEntry[]>,
  nextId: () => string,
): EntryProjector {
  function applyToolCall(call: { id: string; name: string; args: unknown }): void {
    entries.update((previous) => [
      ...previous,
      {
        kind: 'tool',
        id: `tool:${call.id}`,
        name: call.name,
        args: call.args,
        result: undefined,
        status: 'running',
      },
    ]);
  }

  function attachToolResult(payload: PiMessagePayload): void {
    const toolId = `tool:${payload.toolCallId ?? ''}`;
    entries.update((previous) =>
      previous.map((entry) =>
        isToolEntry(entry) && entry.id === toolId
          ? {
              ...entry,
              result: textOf(payload.content),
              status: payload.isError ? 'errored' : 'done',
            }
          : entry,
      ),
    );
  }

  function commitAssistant(payload: PiMessagePayload): void {
    const text = textOf(payload.content);
    if (text !== '')
      entries.update((previous) => [
        ...previous,
        { kind: 'assistant', id: nextId(), content: text },
      ]);
    for (const call of toolCallsOf(payload.content)) applyToolCall(call);
  }

  return {
    applyMessageEnd: (message) => {
      const payload = asPayload(message);
      if (payload === null) return;
      if (payload.role === 'assistant') commitAssistant(payload);
      else if (payload.role === 'toolResult') attachToolResult(payload);
    },
  };
}

/**
 * Creates the thread state: committed entries, the failure notice, and the
 * projection from prompt SSE events into entries. Commits advance the
 * committed-offset tick; error events raise the failure notice.
 *
 * @param nextId stable entry-id source shared with the send path
 * @return thread state core
 */
function createPanelState(nextId: () => string): PanelState {
  const entries = signal<readonly PanelEntry[]>([]);
  const failure = signal<string | null>(null);
  const commitTick = signal(0);
  const projector = createEntryProjector(entries, nextId);

  function handleEvent(event: AssistantPromptEvent): void {
    switch (event.type) {
      case 'message_end':
        projector.applyMessageEnd(event.message);
        commitTick.update((tick) => tick + 1);
        return;
      case 'error':
        failure.set(typeof event.error === 'string' ? event.error : 'assistant error');
        return;
      default:
        // message_start user echoes are skipped: the send path appends the
        // user message optimistically (conversation-state recipe, step 3).
        return;
    }
  }

  return {
    entries,
    failure,
    commitTick,
    commit: () => {
      commitTick.update((tick) => tick + 1);
    },
    handleEvent,
  };
}

/* --- live reply ----------------------------------------------------------- */

/** The live (not yet committed) assistant reply surface. */
interface LiveReply {
  /** The reactive live text. */
  text: Computed<string>;
  /** "true" while the live area is empty. */
  hidden: Computed<string | undefined>;
  /** The streaming markdown template to mount. */
  renderer: StreamRenderer;
}

/**
 * Tracks the live tail of the stream: text beyond the committed offset,
 * rendered through the stream markdown renderer.
 *
 * The offset advance goes through a tick effect so the kernel's batched
 * chunk flush (queued before this effect) has landed before the length is
 * read — a direct read races the flush by one microtask.
 *
 * @param prompt the prompt transport whose stream feeds the reply
 * @param commitTick tick signal advanced on commit/cancel
 * @return the live reply surface
 */
function createLiveReply(prompt: AssistantPrompt, commitTick: Signal<number>): LiveReply {
  const offset = signal(0);
  const text = computed(() => prompt.stream.text().slice(offset()));
  const hidden = computed(() => (text() === '' ? 'true' : undefined));
  const renderer = createChatMarkdownRenderer();

  effect(() => {
    const current = text();
    if (current !== '') renderer.update(current);
  });
  effect(() => {
    commitTick();
    offset.set(prompt.stream.text.peek().length);
  });

  return { text, hidden, renderer };
}

/* --- messageList rendering ------------------------------------------------ */

/** Maps a committed entry to its chat-kit message. */
function toChatMessage(entry: PanelEntry): ChatMessage {
  if (isToolEntry(entry))
    return { id: entry.id, role: 'assistant', content: JSON.stringify(entry) };
  return { id: entry.id, role: entry.kind, content: entry.content };
}

/** Renders a tool-call card from a tool entry. */
function renderToolCard(entry: Extract<PanelEntry, { kind: 'tool' }>): ChatKitHandle {
  return toolCard({
    name: entry.name,
    status: computed(() => entry.status),
    args: entry.args,
    result: entry.result,
  });
}

/** Wraps an assistant render in the chat-kit message wrapper (role assistant). */
function wrapAssistant(id: string, inner: TemplateResult): TemplateResult {
  const wrapper = document.createElement('div');
  wrapper.className = 'oc-chat__msg oc-chat__msg--assistant';
  wrapper.setAttribute('data-message-id', id);
  for (const child of Array.from(inner.fragment.childNodes)) wrapper.appendChild(child);
  const fragment = document.createDocumentFragment();
  fragment.appendChild(wrapper);
  return { fragment, dispose: () => inner.dispose() };
}

/** Builds the messageList render hook over a thread entries source. */
function createRenderMessage(
  entries: Signal<readonly PanelEntry[]>,
): (message: ChatMessage) => TemplateResult | string {
  return (message) => {
    if (message.role === 'user') return message.content;
    const committed = entries().find((entry) => entry.id === message.id);
    const inner =
      committed !== undefined && isToolEntry(committed)
        ? renderToolCard(committed).result
        : markdownView(message.content);
    return wrapAssistant(message.id, inner);
  };
}

/** True while the stream is pending or streaming. */
function isStreaming(stream: Stream): boolean {
  const status = stream.status();
  return status === 'pending' || status === 'streaming';
}

/** The failure-notice surface (hidden while no failure is set). */
function createErrorSurface(failure: Signal<string | null>): {
  hidden: Computed<string | undefined>;
  label: Computed<string>;
} {
  return {
    hidden: computed(() => (failure() === null ? 'true' : undefined)),
    label: computed(() => failure() ?? ''),
  };
}

/**
 * The send action: optimistic user append, transport send, and failure
 * projection when the stream errors.
 *
 * @param prompt the prompt transport
 * @param state thread state to append and annotate
 * @param sessionId chat session to send to
 * @param nextId entry-id source for the optimistic user message
 * @return the send action
 */
function createSendAction(
  prompt: AssistantPrompt,
  state: PanelState,
  sessionId: string,
  nextId: () => string,
): (text: string) => Promise<void> {
  return async (text) => {
    state.entries.update((previous) => [
      ...previous,
      { kind: 'user', id: nextId(), content: text },
    ]);
    state.failure.set(null);
    await prompt.send(sessionId, text);
    if (prompt.stream.status() === 'errored') {
      const error = prompt.stream.error();
      state.failure.set(error instanceof Error ? error.message : 'prompt failed');
    }
  };
}

/* --- view ------------------------------------------------------------------ */

/**
 * Creates the assistant panel for one chat session.
 *
 * @param options session id and fetch seam
 * @return panel handle with the rendered tree and send/cancel/dispose
 */
export function createAssistantPanel(options: AssistantPanelOptions): AssistantPanelView {
  let sequence = 0;
  const nextId = (): string => `panel-${(sequence += 1)}`;
  const state = createPanelState(nextId);
  const prompt = createAssistantPrompt({
    fetchImpl: options.fetchImpl,
    onEvent: state.handleEvent,
  });
  const live = createLiveReply(prompt, state.commitTick);
  const send = createSendAction(prompt, state, options.sessionId, nextId);

  async function cancel(): Promise<void> {
    state.commit();
    await prompt.cancel(options.sessionId);
  }

  const messages = computed(() => state.entries().map(toChatMessage));
  const list = messageList({ messages, render: createRenderMessage(state.entries) });
  const indicator = streamingIndicator({
    stream: prompt.stream,
    onCancel: () => void cancel(),
  });
  const box = composer({
    onSend: (text) => send(text),
    pending: computed(() => isStreaming(prompt.stream)),
  });
  const errorSurface = createErrorSurface(state.failure);

  const root = html`<aside class="oc-assistant" aria-label="Assistant">
    <div class="oc-assistant__messages">${list.result}</div>
    <div class="oc-assistant__live" hidden="${live.hidden}">${live.renderer.result}</div>
    <p class="oc-assistant__error" role="alert" hidden="${errorSurface.hidden}">
      ${errorSurface.label}
    </p>
    ${indicator.result}${box.result}
  </aside>`;

  function dispose(): void {
    list.dispose();
    indicator.dispose();
    box.dispose();
    live.renderer.dispose();
    prompt.dispose();
  }

  return { result: root, send, cancel, dispose };
}
