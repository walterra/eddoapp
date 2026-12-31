/**
 * ordito chat prompt transport for the assistant panel.
 *
 * POSTs the prompt to `/api/chat/sessions/:id/prompt` and consumes the SSE
 * response with ordito's `stream()` primitive plus an SSE-frame transform
 * matching the server's wire format exactly: every frame carries an
 * `event: <type>` line and a `data:` line holding the RpcEvent JSON (see
 * web-api chat-route-handlers handlePrompt). Assistant text deltas
 * (`message_update` events whose `assistantMessageEvent` is a `text_delta`)
 * append into `stream.text()`; every parsed event is dispatched to
 * `onEvent` so the panel can build messages and tool cards.
 *
 * Cancellation mirrors use_chat_api: discard the live tail (so the aborted
 * partial disappears from per-message views), abort the local request, then
 * tell the server to stop the session operation.
 *
 * Event dispatch timing: events are dispatched in a microtask AFTER the
 * chunk's text deltas are queued into the stream buffer, so a `message_end`
 * consumer can call `stream.mark()` and see the chunk's full text past the
 * boundary (core's #97 per-message segmentation).
 */

import { createSSEParser, stream, type SSEvent, type Stream } from '@orditojs/core';

import { getAuthToken } from '../../../api/http';

/** Base path of the chat session API. */
const API_BASE = '/api/chat';

/** Normalized server event from the prompt SSE feed. */
export interface AssistantPromptEvent {
  /** Event type: RpcEvent.type when present, else the SSE event name. */
  type: string;
  /** Remaining RpcEvent fields (message, assistantMessageEvent, error, ...). */
  [key: string]: unknown;
}

/** Options for {@link createAssistantPrompt}. */
export interface AssistantPromptOptions {
  /** Injectable fetch (default globalThis.fetch), test/transport seam. */
  fetchImpl?: typeof fetch;
  /** Called for every parsed SSE event, before its deltas are appended. */
  onEvent?: (event: AssistantPromptEvent) => void;
}

/** Prompt transport handle: the accumulated text stream plus send/cancel. */
export interface AssistantPrompt {
  /** Append-only assistant text buffer (ordito `stream()` primitive). */
  readonly stream: Stream;
  /** Send a prompt; resolves when the SSE feed ends, aborts, or errors. */
  send(sessionId: string, message: string): Promise<void>;
  /** Abort the in-flight request and ask the server to stop. */
  cancel(sessionId: string): Promise<void>;
  /** Dispose the underlying stream. Idempotent. */
  dispose(): void;
}

/** Parses one SSE frame's data as an RpcEvent; unparseable JSON is skipped. */
function toPromptEvent(sse: SSEvent): AssistantPromptEvent | null {
  try {
    const parsed = JSON.parse(sse.data) as Record<string, unknown>;
    const type = typeof parsed.type === 'string' ? parsed.type : sse.event;
    return { ...parsed, type };
  } catch {
    return null;
  }
}

/** Extracts the streamed text delta from one `message_update` event. */
function deltaOf(event: AssistantPromptEvent): string {
  if (event.type !== 'message_update') return '';
  const inner = event.assistantMessageEvent;
  if (typeof inner !== 'object' || inner === null) return '';
  const candidate = inner as { type?: unknown; delta?: unknown };
  if (candidate.type !== 'text_delta' || typeof candidate.delta !== 'string') return '';
  return candidate.delta;
}

/**
 * Builds the stream transform: parses SSE frames through ordito's parser
 * core, returns the text deltas collected so far for `stream()` to append,
 * and dispatches each parsed event to onEvent in a microtask — after the
 * chunk's text has been queued, so `stream.mark()` at a `message_end`
 * boundary observes the complete buffer.
 *
 * @param onEvent event sink for every parsed RpcEvent
 * @return transform for `stream().send()` (one raw chunk in, text out)
 */
function createTransform(
  onEvent: (event: AssistantPromptEvent) => void,
): (chunk: string) => string {
  const encoder = new TextEncoder();
  let collected: AssistantPromptEvent[] = [];
  const parser = createSSEParser((sse) => {
    const event = toPromptEvent(sse);
    if (event !== null) collected.push(event);
  });
  return (chunk) => {
    parser.feed(encoder.encode(chunk));
    const events = collected;
    collected = [];
    const text = events.map(deltaOf).join('');
    queueMicrotask(() => events.forEach(onEvent));
    return text;
  };
}

/** Builds the prompt URL for a session. */
function promptUrl(sessionId: string, action: 'prompt' | 'abort'): string {
  return `${API_BASE}/sessions/${encodeURIComponent(sessionId)}/${action}`;
}

/** Auth headers shared by the prompt POST and the abort POST. */
function authHeaders(): Record<string, string> {
  const token = getAuthToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * Creates the assistant prompt transport around ordito's `stream()`.
 *
 * @param options fetch seam and per-event callback
 * @return prompt handle with send/cancel and the accumulated text stream
 */
export function createAssistantPrompt(options: AssistantPromptOptions = {}): AssistantPrompt {
  const onEvent = options.onEvent ?? (() => undefined);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const promptStream =
    options.fetchImpl === undefined ? stream() : stream({ fetchImpl: options.fetchImpl });

  async function send(sessionId: string, message: string): Promise<void> {
    await promptStream.send(promptUrl(sessionId, 'prompt'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ message }),
      transform: createTransform(onEvent),
    });
  }

  async function cancel(sessionId: string): Promise<void> {
    promptStream.discard();
    promptStream.abort();
    try {
      await fetchFn(promptUrl(sessionId, 'abort'), { method: 'POST', headers: authHeaders() });
    } catch {
      // Best effort: the local abort already stopped rendering.
    }
  }

  return {
    stream: promptStream,
    send,
    cancel,
    dispose: () => {
      promptStream.dispose();
    },
  };
}
