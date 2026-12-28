/**
 * ordito resource layer for the chat API.
 *
 * Sessions are a keyed resource list under ["chat","sessions"]; threads are
 * keyed by id under ["chat","thread",id]; older history pages live under
 * ["chat","thread",id,"page",n] (newest page first), enumerable via
 * listResourceKeys per the conversation recipe in core's stream docs. The
 * prompt RPC streams assistant text deltas through a core `stream()` buffer
 * with an SSE transform; sends append the user message optimistically with
 * rollback via mutation() optimistic writes.
 */

import {
  invalidateResources,
  listResourceKeys,
  mutation,
  resource,
  type Mutation,
  type Resource,
} from '@orditojs/core';

import type {
  ChatSession,
  ContentBlock,
  CreateChatSessionRequest,
  SessionEntry,
  TextContent,
} from '@eddo/core-shared';

import { apiRequest } from '../../../api/http';
import { orditoKey } from '../../todo_resources';

/** Serialized key of the sessions list resource. */
export function chatSessionsKey(): string {
  return orditoKey('chat', 'sessions');
}

/** Serialized key of one thread resource. */
export function chatThreadKey(sessionId: string): string {
  return orditoKey('chat', 'thread', sessionId);
}

/** Serialized key of one history page of a thread. */
export function chatThreadPageKey(sessionId: string, page: number): string {
  return orditoKey('chat', 'thread', sessionId, 'page', page);
}

/** Entries per history page (server returns full history; pages slice it). */
export const CHAT_THREAD_PAGE_SIZE = 50;

/**
 * SWR window in ms. Without it every tracked read revalidates, and a
 * background GET resolving after an optimistic write clobbers it.
 */
export const CHAT_SWR_MS = 30_000;

/** Loaded thread: session metadata plus its entries, oldest first. */
export interface ChatThread {
  session: ChatSession;
  entries: SessionEntry[];
}

/** One thread message shaped for the chat kit's messageList. */
export interface ThreadMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly content: string;
}

function byUpdatedAtDesc(a: ChatSession, b: ChatSession): number {
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

/** Extracts text from a message's string or content-block content. */
function blockText(content: string | ContentBlock[]): string {
  if (typeof content === 'string') return content;
  return content
    .filter((block): block is TextContent => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
}

/** Converts persisted message entries into kit messages (user/assistant). */
export function entriesToThreadMessages(entries: readonly SessionEntry[]): ThreadMessage[] {
  const messages: ThreadMessage[] = [];
  entries.forEach((entry, index) => {
    if (entry.type !== 'message') return;
    const message = entry.message;
    if (message.role !== 'user' && message.role !== 'assistant') return;
    messages.push({
      id: `${entry.id}-${String(index)}`,
      role: message.role,
      content: blockText(message.content),
    });
  });
  return messages;
}

/** Fetches the sessions list, newest first, as a keyed resource. */
export function chatSessionsResource(): Resource<ChatSession[]> {
  return resource<ChatSession[]>(
    async (signal) => {
      const response = await apiRequest<{ sessions: ChatSession[] }>('/api/chat/sessions', {
        signal,
      });
      return [...response.sessions].sort(byUpdatedAtDesc);
    },
    { key: chatSessionsKey(), swr: CHAT_SWR_MS },
  );
}

/** Fetches one session with its entries as a keyed resource. */
export function chatThreadResource(sessionId: string): Resource<ChatThread> {
  return resource<ChatThread>(
    async (signal) =>
      apiRequest<ChatThread>(`/api/chat/sessions/${encodeURIComponent(sessionId)}`, { signal }),
    { key: chatThreadKey(sessionId), swr: CHAT_SWR_MS },
  );
}

/** Fetches one history page (newest page first) as a keyed resource. */
export function chatThreadPageResource(sessionId: string, page: number): Resource<SessionEntry[]> {
  return resource<SessionEntry[]>(
    async () => {
      const thread = await chatThreadResource(sessionId).refresh();
      const entries = thread?.data?.entries ?? [];
      const start = Math.max(0, entries.length - (page + 1) * CHAT_THREAD_PAGE_SIZE);
      const end = Math.max(0, entries.length - page * CHAT_THREAD_PAGE_SIZE);
      return entries.slice(start, end);
    },
    { key: chatThreadPageKey(sessionId, page), swr: CHAT_SWR_MS },
  );
}

/** Number of history pages loaded (registered) for a thread. */
export function loadedThreadPageCount(sessionId: string): number {
  return listResourceKeys(['chat', 'thread', sessionId, 'page']).length;
}

/** Creates a session on the server and revalidates the sessions list. */
export function createSessionMutation(): Mutation<CreateChatSessionRequest, ChatSession> {
  return mutation(
    async (request: CreateChatSessionRequest) => {
      const response = await apiRequest<{ session: ChatSession }>('/api/chat/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });
      invalidateResources(['chat', 'sessions']);
      return response.session;
    },
    { key: 'chat:create-session' },
  );
}

/** Deletes a session, optimistically removing it from cached lists. */
export function deleteSessionMutation(): Mutation<string, void> {
  return mutation(
    async (sessionId: string) => {
      await apiRequest<unknown>(`/api/chat/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
      invalidateResources(['chat', 'sessions']);
    },
    {
      key: 'chat:delete-session',
      optimistic: (sessionId, ctx) => {
        ctx.update<ChatSession[]>(chatSessionsKey(), (previous) =>
          previous?.filter((session) => session._id !== sessionId),
        );
        ctx.update<ChatThread>(chatThreadKey(sessionId), () => undefined);
      },
    },
  );
}

/** Starts (spawns) a stopped session; the caller revalidates the thread. */
export function startSessionMutation(): Mutation<string, void> {
  return mutation(
    async (sessionId: string) => {
      await apiRequest<unknown>(`/api/chat/sessions/${encodeURIComponent(sessionId)}/start`, {
        method: 'POST',
      });
    },
    { key: 'chat:start-session' },
  );
}
