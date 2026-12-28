/**
 * Hook surface for the chat API, backed by ordito resources and mutations.
 * Session reads are keyed resources; lifecycle mutations invalidate the
 * ["chat"] prefix so list and detail views settle with server truth.
 */

import { invalidateResources } from '@orditojs/core';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { ChatSession, CreateChatSessionRequest } from '@eddo/core-shared';

import { getAuthToken } from '../api/http';
import {
  StartSessionError,
  chatSessionResource,
  chatSessionsResource,
  createSessionMutation,
  deleteSessionMutation,
  startSessionMutation,
  stopSessionMutation,
} from '../ordito/chat_resources';
import { type ReactMutationCompat, useReactMutation } from './use_mutation_compat';
import { useResourceResult } from './use_resource_result';

// Re-export for callers importing from the hook module.
export { StartSessionError };

/** RPC event from SSE stream */
export interface RpcEvent {
  type: string;
  [key: string]: unknown;
}

/** Options for the single-session hook */
interface ChatSessionOptions {
  /** Poll interval in ms while provided */
  refetchInterval?: number;
}

/** Use chat sessions list */
export function useChatSessions() {
  const source = useMemo(() => chatSessionsResource(), []);
  return useResourceResult(source);
}

/** Single chat session with entries; polls at refetchInterval when set */
export function useChatSession(sessionId: string | null, options?: ChatSessionOptions) {
  const id = sessionId ?? '';
  const refetchInterval = options?.refetchInterval;
  const source = useMemo(() => chatSessionResource(id), [id]);
  const result = useResourceResult(source, !!sessionId);

  // Poll the session while the caller asks for it (container startup)
  useEffect(() => {
    if (!refetchInterval || !sessionId) return;
    const timer = setInterval(() => void source.refresh(), refetchInterval);
    return () => clearInterval(timer);
  }, [refetchInterval, sessionId, source]);

  return result;
}

/** Create session mutation */
export function useCreateSession(): ReactMutationCompat<CreateChatSessionRequest, ChatSession> {
  const source = useMemo(() => createSessionMutation(), []);
  return useReactMutation<CreateChatSessionRequest, ChatSession>(source);
}

/** Delete session mutation */
export function useDeleteSession(): ReactMutationCompat<string, void> {
  const source = useMemo(() => deleteSessionMutation(), []);
  return useReactMutation<string, void>(source);
}

/** Start session mutation */
export function useStartSession(): ReactMutationCompat<string, void> {
  const source = useMemo(() => startSessionMutation(), []);
  return useReactMutation<string, void>(source);
}

/** Stop session mutation */
export function useStopSession(): ReactMutationCompat<string, void> {
  const source = useMemo(() => stopSessionMutation(), []);
  return useReactMutation<string, void>(source);
}

/** Fetch with auth header */
async function fetchWithAuth(url: string, options: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  return fetch(url, {
    ...options,
    headers: {
      ...options.headers,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

/** Parse SSE lines from buffer */
function parseSSELines(buffer: string, onEvent: (event: RpcEvent) => void): string {
  const lines = buffer.split('\n');
  const remaining = lines.pop() ?? '';

  for (const line of lines) {
    if (!line.startsWith('data: ')) continue;
    try {
      const event: RpcEvent = JSON.parse(line.slice(6));
      onEvent(event);
    } catch {
      // Invalid JSON, skip
    }
  }

  return remaining;
}

/** Stream prompt response */
async function streamPrompt(
  sessionId: string,
  message: string,
  signal: AbortSignal,
  onEvent: (event: RpcEvent) => void,
): Promise<void> {
  const token = getAuthToken();
  const response = await fetch(`/api/chat/sessions/${sessionId}/prompt`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message }),
    signal,
  });

  if (!response.ok) throw new Error('Failed to send prompt');
  if (!response.body) throw new Error('No response body');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    buffer = parseSSELines(buffer, onEvent);
  }
}

/** Hook for sending prompts with SSE streaming */
export function useSendPrompt(sessionId: string | null) {
  const [isStreaming, setIsStreaming] = useState(false);
  const [events, setEvents] = useState<RpcEvent[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);

  const sendPrompt = useMemo(
    () =>
      async (message: string, onEvent?: (event: RpcEvent) => void): Promise<void> => {
        if (!sessionId) return;

        setIsStreaming(true);
        setEvents([]);
        abortControllerRef.current = new AbortController();

        try {
          await streamPrompt(sessionId, message, abortControllerRef.current.signal, (event) => {
            setEvents((prev) => [...prev, event]);
            onEvent?.(event);
          });
        } finally {
          setIsStreaming(false);
          abortControllerRef.current = null;
          // Always refresh the session to pick up the settled state
          invalidateResources(['chat', 'session', sessionId]);
        }
      },
    [sessionId],
  );

  const abort = useMemo(
    () => async (): Promise<void> => {
      abortControllerRef.current?.abort();
      if (sessionId) {
        await fetchWithAuth(`/api/chat/sessions/${sessionId}/abort`, { method: 'POST' });
      }
    },
    [sessionId],
  );

  return { sendPrompt, abort, isStreaming, events };
}
