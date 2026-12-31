/**
 * ordito resource port for the chat API.
 *
 * Sessions list, single session (with entries), and the session lifecycle
 * mutations (create/delete/start/stop). Mutations invalidate the ["chat"]
 * prefix on success so list and detail views settle with server truth.
 */

import {
  invalidateResources,
  mutation,
  resourceKey,
  type Mutation,
  type Resource,
} from '@orditojs/core';

import {
  type ChatSession,
  type CreateChatSessionRequest,
  type SessionEntry,
} from '@eddo/core-shared';

import { getAuthToken } from '../api/http';
import { trackedResource } from './tracked_resource';

/** Base path of the chat REST API. */
const API_BASE = '/api/chat';

/** Fetch with the auth header from localStorage. */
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

/** Response of the sessions-list endpoint. */
interface ListSessionsResponse {
  sessions: ChatSession[];
}

/** Response of the single-session endpoint. */
export interface GetSessionResponse {
  session: ChatSession;
  entries: SessionEntry[];
}

/** Serialized resource key for the sessions list. */
export function chatSessionsKey(): string {
  return resourceKey('chat', 'sessions');
}

/** Serialized resource key for one session with its entries. */
export function chatSessionKey(sessionId: string): string {
  return resourceKey('chat', 'session', sessionId);
}

/** Invalidates every cached chat resource. */
function invalidateChat(): void {
  invalidateResources(['chat']);
}

/**
 * Fetches the chat sessions list as a keyed resource.
 *
 * @return the sessions-list resource
 */
export function chatSessionsResource(): Resource<ChatSession[]> {
  return trackedResource<ChatSession[]>(
    async (signal) => {
      void signal;
      const response = await fetchWithAuth(`${API_BASE}/sessions`);
      if (!response.ok) throw new Error('Failed to fetch sessions');
      const data: ListSessionsResponse = await response.json();
      return data.sessions;
    },
    { key: chatSessionsKey() },
  );
}

/**
 * Fetches one chat session with its entries as a keyed resource.
 *
 * @param sessionId id of the session to fetch
 * @return the session-detail resource
 */
export function chatSessionResource(sessionId: string): Resource<GetSessionResponse | null> {
  return trackedResource<GetSessionResponse | null>(
    async (signal) => {
      void signal;
      const response = await fetchWithAuth(`${API_BASE}/sessions/${sessionId}`);
      if (!response.ok) throw new Error('Failed to fetch session');
      return response.json();
    },
    { key: chatSessionKey(sessionId) },
  );
}

/** Error thrown when starting a session fails, carrying server details. */
export class StartSessionError extends Error {
  /**
   * @param message human-readable failure message
   * @param details optional server-provided detail string
   */
  constructor(
    message: string,
    public readonly details?: string,
  ) {
    super(message);
    this.name = 'StartSessionError';
  }
}

/** Mutation creating a chat session. */
export function createSessionMutation(): Mutation<CreateChatSessionRequest, ChatSession> {
  return mutation(
    async (request: CreateChatSessionRequest) => {
      const response = await fetchWithAuth(`${API_BASE}/sessions`, {
        method: 'POST',
        body: JSON.stringify(request),
      });
      if (!response.ok) throw new Error('Failed to create session');
      const data = await response.json();
      invalidateChat();
      return data.session as ChatSession;
    },
    { key: 'chat:create-session' },
  );
}

/** Mutation deleting a chat session. */
export function deleteSessionMutation(): Mutation<string, void> {
  return mutation(
    async (sessionId: string) => {
      const response = await fetchWithAuth(`${API_BASE}/sessions/${sessionId}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Failed to delete session');
      invalidateChat();
    },
    { key: 'chat:delete-session' },
  );
}

/** Mutation starting a session container; throws StartSessionError on failure. */
export function startSessionMutation(): Mutation<string, void> {
  return mutation(
    async (sessionId: string) => {
      try {
        const response = await fetchWithAuth(`${API_BASE}/sessions/${sessionId}/start`, {
          method: 'POST',
        });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new StartSessionError(data.error ?? 'Failed to start session', data.error);
        }
      } finally {
        // Always refresh session and sessions list to get latest state.
        invalidateResources(['chat', 'session', sessionId]);
        invalidateResources(['chat', 'sessions']);
      }
    },
    { key: 'chat:start-session' },
  );
}

/** Mutation stopping a session container. */
export function stopSessionMutation(): Mutation<string, void> {
  return mutation(
    async (sessionId: string) => {
      const response = await fetchWithAuth(`${API_BASE}/sessions/${sessionId}/stop`, {
        method: 'POST',
      });
      if (!response.ok) throw new Error('Failed to stop session');
      invalidateResources(['chat', 'session', sessionId]);
      invalidateResources(['chat', 'sessions']);
    },
    { key: 'chat:stop-session' },
  );
}
