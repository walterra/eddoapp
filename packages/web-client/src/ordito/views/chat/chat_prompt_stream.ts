/**
 * Prompt transport for chat threads: one core `stream()` buffer per thread
 * carrying the SSE RPC events from POST /api/chat/sessions/:id/prompt.
 *
 * The stream transform parses `data: {...}` lines, extracts assistant
 * `text_delta` payloads into the append-only buffer, and throws on the
 * server's `error` event so the stream lands `errored`. Sends append the
 * user message optimistically (mutation optimistic write) and roll it back
 * when the stream fails; on success the thread resource revalidates so the
 * server-persisted exchange replaces the optimistic entry.
 *
 * The transform ignores `message_end`: every assistant delta of one prompt
 * turn accumulates into a single growing message. Core #97 per-message
 * segmentation is deliberately not used here (the assistant panel segments
 * per message); do not wire segmentation into this transform without
 * reworking the thread view's tail handling.
 */

import { invalidateResource, mutation, stream, type Mutation, type Stream } from '@orditojs/core';

import type { SessionEntry, SessionMessageEntry } from '@eddo/core-shared';

import { apiRequest, getAuthToken } from '../../../api/http';
import { chatThreadKey, type ChatThread } from './chat_api';

/** RPC event streamed by the prompt endpoint (pi-coding-agent shapes). */
export interface PromptRpcEvent {
  readonly type: string;
  readonly error?: unknown;
  readonly assistantMessageEvent?: { readonly type?: string; readonly delta?: string };
}

/** A prompt channel bound to one session: stream buffer plus send/abort. */
export interface PromptSession {
  /** The append-only assistant-text buffer (core `stream()`). */
  readonly stream: Stream;
  /** Sends a prompt; resolves when the stream ends, rejects on error. */
  sendPrompt(text: string): Promise<void>;
  /** Aborts the in-flight request and tells the server to abort. */
  abortPrompt(): Promise<void>;
  /** Disposes the stream, aborting any in-flight request. Idempotent. */
  dispose(): void;
}

/** Parses one SSE `data:` payload; returns undefined on invalid JSON. */
function parseEvent(json: string): PromptRpcEvent | undefined {
  try {
    return JSON.parse(json) as PromptRpcEvent;
  } catch {
    return undefined;
  }
}

/** Extracts the assistant delta from an event, if it carries one. */
function eventDelta(event: PromptRpcEvent): string {
  const update = event.assistantMessageEvent;
  if (event.type !== 'message_update') return '';
  if (update?.type !== 'text_delta' || update.delta === undefined) return '';
  return update.delta;
}

/** Builds a stateful SSE transform: deltas out, error events as throws. */
function createPromptTransform(): (chunk: string) => string {
  let buffer = '';
  return (chunk: string): string => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    let text = '';
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const event = parseEvent(line.slice(6));
      if (event === undefined) continue;
      if (event.type === 'error') throw new Error(String(event.error ?? 'Prompt failed'));
      text += eventDelta(event);
    }
    return text;
  };
}

/** Builds authenticated JSON headers for the prompt request. */
function promptHeaders(): Record<string, string> {
  const token = getAuthToken();
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/** Creates the prompt session for one chat thread. */
export function createPromptSession(sessionId: string): PromptSession {
  const promptStream = stream();
  const base = `/api/chat/sessions/${encodeURIComponent(sessionId)}`;

  const sendPrompt = async (text: string): Promise<void> => {
    await promptStream.send(`${base}/prompt`, {
      method: 'POST',
      headers: promptHeaders(),
      body: JSON.stringify({ message: text }),
      transform: createPromptTransform(),
    });
    if (promptStream.status.peek() === 'errored') throw promptStream.error.peek();
  };

  const abortPrompt = async (): Promise<void> => {
    promptStream.abort();
    await apiRequest<unknown>(`${base}/abort`, { method: 'POST' }).catch(() => undefined);
  };

  return {
    stream: promptStream,
    sendPrompt,
    abortPrompt,
    dispose: () => promptStream.dispose(),
  };
}

let optimisticSeq = 0;

/** Builds the optimistic user-message entry appended before the server answers. */
export function optimisticUserEntry(text: string): SessionMessageEntry {
  optimisticSeq += 1;
  return {
    type: 'message',
    id: `optimistic-${String(optimisticSeq)}`,
    parentId: null,
    timestamp: new Date().toISOString(),
    message: { role: 'user', content: text },
  };
}

/** A prompt send: optimistic user append, streamed reply, rollback on error. */
export type SendPromptInput = { readonly text: string };

/**
 * Builds the send-prompt mutation for one thread.
 *
 * @param prompt the thread's prompt session
 * @param sessionId the thread's session id
 * @return mutation whose run({text}) streams the reply; the user message
 *   appears optimistically and rolls back when the stream fails
 */
export function sendPromptMutation(
  prompt: PromptSession,
  sessionId: string,
): Mutation<SendPromptInput, void> {
  return mutation(
    async ({ text }: SendPromptInput) => {
      await prompt.sendPrompt(text);
      // The server persisted every message_end; revalidate to replace the
      // optimistic user entry with the persisted exchange.
      invalidateResource(chatThreadKey(sessionId));
    },
    {
      key: `chat:prompt:${sessionId}`,
      optimistic: ({ text }, ctx) => {
        const entry: SessionEntry = optimisticUserEntry(text);
        ctx.update<ChatThread>(chatThreadKey(sessionId), (previous) =>
          previous === undefined
            ? previous
            : { ...previous, entries: [...previous.entries, entry] },
        );
      },
    },
  );
}
