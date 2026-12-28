/**
 * Hook surface for the chat API, backed by ordito resources and mutations.
 * Session reads are keyed resources; lifecycle mutations invalidate the
 * ["chat"] prefix so list and detail views settle with server truth.
 */

import { useEffect, useMemo } from 'react';

import type { ChatSession, CreateChatSessionRequest } from '@eddo/core-shared';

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
