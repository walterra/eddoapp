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
} from '@eddo/core-shared';

import type { ChatMessage, ChatMessagePart } from '@orditojs/ui-components';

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

/** Text, thinking, and image parts extracted from one message content. */
interface ContentParts {
  readonly text: string;
  readonly thinking: string;
  readonly images: readonly string[];
}

function byUpdatedAtDesc(a: ChatSession, b: ChatSession): number {
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

/**
 * Extracts the image source of one content block as a URL.
 *
 * Supports the persisted core-shared shape (`source` union) and the
 * pi-coding-agent wire shape (`data` + `mimeType` directly).
 *
 * @param block the content block to inspect
 * @return data or remote URL, or undefined for non-image blocks
 */
function imageSrcOf(block: ContentBlock | Record<string, unknown>): string | undefined {
  const candidate = block as {
    type?: unknown;
    source?: unknown;
    data?: unknown;
    mimeType?: unknown;
  };
  if (candidate.type !== 'image') return undefined;
  const source = candidate.source as
    { type?: unknown; data?: unknown; mediaType?: unknown; url?: unknown } | undefined;
  if (source !== undefined) {
    if (source.type === 'base64' && typeof source.data === 'string') {
      return `data:${String(source.mediaType ?? 'image/png')};base64,${source.data}`;
    }
    if (source.type === 'url' && typeof source.url === 'string') return source.url;
  }
  if (typeof candidate.data === 'string') {
    return `data:${String(candidate.mimeType ?? 'image/png')};base64,${candidate.data}`;
  }
  return undefined;
}

/** Splits a message's string or content-block content into parts. */
function splitContent(content: string | ContentBlock[]): ContentParts {
  if (typeof content === 'string') return { text: content, thinking: '', images: [] };
  const texts: string[] = [];
  const thoughts: string[] = [];
  const images: string[] = [];
  for (const block of content) {
    const candidate = block as { type?: unknown; text?: unknown; thinking?: unknown };
    if (candidate.type === 'text' && typeof candidate.text === 'string') texts.push(candidate.text);
    else if (candidate.type === 'thinking' && typeof candidate.thinking === 'string') {
      thoughts.push(candidate.thinking);
    } else {
      const src = imageSrcOf(block);
      if (src !== undefined) images.push(src);
    }
  }
  return { text: texts.join('\n'), thinking: thoughts.join('\n'), images };
}

/**
 * Builds the rich parts of one message (thinking, images, text) in render
 * order; assistant text becomes a text part (markdown-rendered by the view),
 * user text stays the plain `content` fallback.
 */
function partsOfMessage(
  role: 'user' | 'assistant',
  parts: ContentParts,
): ReadonlyArray<ChatMessagePart> {
  const rich: ChatMessagePart[] = [];
  if (parts.thinking !== '') rich.push({ kind: 'thinking', text: parts.thinking });
  for (const src of parts.images) rich.push({ kind: 'image', src, alt: 'Attached image' });
  if (role === 'assistant' && parts.text !== '') rich.push({ kind: 'text', text: parts.text });
  return rich;
}

/** Projects one persisted message onto a kit message. */
function messageOf(
  message: { readonly role: 'user' | 'assistant'; readonly content: unknown },
  id: string,
): ChatMessage {
  const parts = splitContent(message.content as string | ContentBlock[]);
  const rich = partsOfMessage(message.role, parts);
  return {
    id,
    role: message.role,
    content: parts.text,
    ...(rich.length === 0 ? {} : { parts: rich }),
  };
}

/**
 * Converts persisted message entries into kit messages (user/assistant).
 *
 * Rich content lands on the kit's parts model (ordito #115): thinking
 * blocks, images, and assistant text become parts; plain messages carry
 * their text as `content`. Tool calls and tool results are not projected:
 * chat history renders text, thinking, and images only.
 *
 * @param entries the persisted session entries
 * @return the kit messages, oldest first
 */
export function entriesToChatMessages(entries: readonly SessionEntry[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  entries.forEach((entry, index) => {
    if (entry.type !== 'message') return;
    const message = entry.message;
    if (message.role !== 'user' && message.role !== 'assistant') return;
    messages.push(messageOf(message, `${entry.id}-${String(index)}`));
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
