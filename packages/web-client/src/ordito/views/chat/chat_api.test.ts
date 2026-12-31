/**
 * Tests for the ordito chat API resource layer.
 */
import { clearResourceCache, listResourceKeys, peekResource } from '@orditojs/core';
import { settle, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  ChatSession,
  ContentBlock,
  SessionEntry,
  SessionMessageEntry,
  UserMessage,
} from '@eddo/core-shared';

import {
  CHAT_THREAD_PAGE_SIZE,
  chatSessionsKey,
  chatSessionsResource,
  chatThreadKey,
  chatThreadPageKey,
  chatThreadPageResource,
  chatThreadResource,
  createSessionMutation,
  deleteSessionMutation,
  entriesToChatMessages,
  loadedThreadPageCount,
  type ChatThread,
} from './chat_api';
import { createPromptSession, sendPromptMutation } from './chat_prompt_stream';

function makeSession(id: string, updatedAt = '2026-01-01T00:00:00.000Z'): ChatSession {
  return {
    _id: id,
    version: 'alpha1',
    username: 'tester',
    name: `session ${id}`,
    createdAt: updatedAt,
    updatedAt,
    containerState: 'running',
    worktreeState: 'ready',
    stats: {
      messageCount: 0,
      userMessageCount: 0,
      assistantMessageCount: 0,
      toolCallCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalCost: 0,
    },
  };
}

function makeUserEntry(id: string, text: string): SessionMessageEntry {
  return {
    type: 'message',
    id,
    parentId: null,
    timestamp: '2026-01-01T00:00:00.000Z',
    message: { role: 'user', content: text },
  };
}

function makeAssistantEntry(id: string, text: string): SessionMessageEntry {
  return {
    type: 'message',
    id,
    parentId: null,
    timestamp: '2026-01-01T00:00:00.000Z',
    message: { role: 'assistant', content: [{ type: 'text', text }] },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Builds an SSE response emitting the given RPC events. */
function sseResponse(events: unknown[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const event of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      }
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

/** Minimal localStorage mock; http.ts reads the auth token from it. */
const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: vi.fn((key: string) => localStorageMock.store[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageMock.store[key] = value;
  }),
  removeItem: vi.fn((key: string) => {
    delete localStorageMock.store[key];
  }),
  clear: vi.fn(() => {
    localStorageMock.store = {};
  }),
  key: vi.fn(() => null),
  length: 0,
};

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  clearResourceCache();
  vi.unstubAllGlobals();
});

describe('chatSessionsResource', () => {
  it('caches sessions sorted newest first', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          sessions: [
            makeSession('old', '2026-01-01T00:00:00.000Z'),
            makeSession('new', '2026-06-01T00:00:00.000Z'),
          ],
        }),
      ),
    );

    await chatSessionsResource().refresh();
    await waitFor(() => peekResource<ChatSession[]>(chatSessionsKey()) !== undefined);

    expect(peekResource<ChatSession[]>(chatSessionsKey())?.map((s) => s._id)).toEqual([
      'new',
      'old',
    ]);
  });
});

describe('chatThreadResource', () => {
  it('loads a session with entries and maps kit messages', async () => {
    const entries = [makeUserEntry('e1', 'hello'), makeAssistantEntry('e2', 'hi there')];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ session: makeSession('s1'), entries })),
    );

    await chatThreadResource('s1').refresh();
    await waitFor(() => peekResource<ChatThread>(chatThreadKey('s1')) !== undefined);

    const thread = peekResource<ChatThread>(chatThreadKey('s1'));
    expect(thread?.session._id).toBe('s1');
    expect(entriesToChatMessages(thread?.entries ?? [])).toEqual([
      { id: 'e1-0', role: 'user', content: 'hello' },
      {
        id: 'e2-1',
        role: 'assistant',
        content: 'hi there',
        parts: [{ kind: 'text', text: 'hi there' }],
      },
    ]);
  });

  it('extracts thinking blocks and image blocks into thread messages', async () => {
    const entries: SessionEntry[] = [
      {
        type: 'message',
        id: 'e1',
        parentId: null,
        timestamp: '2026-01-01T00:00:00.000Z',
        message: {
          role: 'user',
          content: [
            {
              type: 'image',
              data: 'BASE64DATA',
              mimeType: 'image/jpeg',
            } as unknown as ContentBlock,
          ],
        },
      },
      {
        type: 'message',
        id: 'e2',
        parentId: null,
        timestamp: '2026-01-01T00:00:00.000Z',
        message: {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'let me consider' },
            { type: 'text', text: 'the answer' },
            {
              type: 'image',
              source: { type: 'base64', mediaType: 'image/png', data: 'PNGDATA' },
            },
          ],
        },
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ session: makeSession('s1'), entries })),
    );

    await chatThreadResource('s1').refresh();
    await waitFor(() => peekResource<ChatThread>(chatThreadKey('s1')) !== undefined);

    const messages = entriesToChatMessages(
      peekResource<ChatThread>(chatThreadKey('s1'))?.entries ?? [],
    );
    expect(messages[0]).toEqual({
      id: 'e1-0',
      role: 'user',
      content: '',
      parts: [{ kind: 'image', src: 'data:image/jpeg;base64,BASE64DATA', alt: 'Attached image' }],
    });
    expect(messages[1]).toEqual({
      id: 'e2-1',
      role: 'assistant',
      content: 'the answer',
      parts: [
        { kind: 'thinking', text: 'let me consider' },
        { kind: 'image', src: 'data:image/png;base64,PNGDATA', alt: 'Attached image' },
        { kind: 'text', text: 'the answer' },
      ],
    });
  });
});

describe('history pagination', () => {
  it('slices newest-first pages and enumerates them by prefix', async () => {
    const entries: SessionEntry[] = Array.from({ length: 120 }, (_, index) =>
      makeUserEntry(`e${index}`, `message ${index}`),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ session: makeSession('s1'), entries })),
    );

    await chatThreadResource('s1').refresh();
    for (const page of [0, 1, 2]) await chatThreadPageResource('s1', page).refresh();

    expect(listResourceKeys(['chat', 'thread', 's1', 'page'])).toHaveLength(3);
    expect(loadedThreadPageCount('s1')).toBe(3);
    // Page 0 is the newest page: entries 70..119.
    const page0 = peekResource<SessionEntry[]>(chatThreadPageKey('s1', 0));
    expect(page0?.[0]?.id).toBe('e70');
    expect(page0).toHaveLength(CHAT_THREAD_PAGE_SIZE);
    expect(peekResource<SessionEntry[]>(chatThreadPageKey('s1', 2))?.[0]?.id).toBe('e0');
  });
});

describe('session mutations', () => {
  it('creates a session and revalidates the list', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
        String(input).endsWith('/sessions') && init?.method === 'POST'
          ? jsonResponse({ session: makeSession('created') }, 201)
          : jsonResponse({ sessions: [makeSession('created')] }),
      ),
    );
    await chatSessionsResource().refresh();

    const session = await createSessionMutation().run({ name: 'New' });

    expect(session._id).toBe('created');
    await waitFor(() => peekResource<ChatSession[]>(chatSessionsKey())?.length === 1);
  });

  it('optimistically removes a deleted session', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ sessions: [makeSession('a'), makeSession('b')] })),
    );
    await chatSessionsResource().refresh();
    await waitFor(() => peekResource<ChatSession[]>(chatSessionsKey())?.length === 2);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ success: true })),
    );
    await deleteSessionMutation().run('a');

    expect(peekResource<ChatSession[]>(chatSessionsKey())?.map((s) => s._id)).toEqual(['b']);
  });
});

describe('sendPromptMutation', () => {
  /** Fetch router: thread GET plus prompt POST. */
  function stubChatFetch(entries: SessionEntry[], promptEvents: unknown[] | number): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/prompt')) {
          return typeof promptEvents === 'number'
            ? jsonResponse({ error: 'nope' }, promptEvents)
            : sseResponse(promptEvents);
        }
        return jsonResponse({ session: makeSession('s1'), entries });
      }),
    );
  }

  async function loadThread(): Promise<void> {
    await chatThreadResource('s1').refresh();
    await waitFor(() => peekResource<ChatThread>(chatThreadKey('s1')) !== undefined);
  }

  function cachedEntries(): SessionEntry[] {
    return peekResource<ChatThread>(chatThreadKey('s1'))?.entries ?? [];
  }

  it('appends the user message optimistically and streams the reply', async () => {
    stubChatFetch(
      [],
      [
        { type: 'message_start', message: { role: 'user', content: 'hi' } },
        { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'Hel' } },
        { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'lo' } },
        { type: 'agent_end' },
      ],
    );
    await loadThread();

    const prompt = createPromptSession('s1');
    const run = sendPromptMutation(prompt, 's1').run({ text: 'hi' });

    // Optimistic write lands before the server answers.
    const entriesNow = cachedEntries();
    expect(entriesNow[entriesNow.length - 1]?.type).toBe('message');
    const optimistic = entriesNow[entriesNow.length - 1] as SessionMessageEntry;
    expect((optimistic.message as UserMessage).content).toBe('hi');

    await run;
    expect(prompt.stream.text.peek()).toBe('Hello');
    expect(prompt.stream.status.peek()).toBe('done');
    prompt.dispose();
  });

  it('rolls the optimistic message back when the request fails', async () => {
    stubChatFetch([], 500);
    await loadThread();

    const prompt = createPromptSession('s1');
    await expect(sendPromptMutation(prompt, 's1').run({ text: 'hi' })).rejects.toThrow();

    expect(cachedEntries()).toHaveLength(0);
    await settle();
    prompt.dispose();
  });

  it('rolls back and surfaces the server error event', async () => {
    stubChatFetch([], [{ type: 'error', error: 'boom' }]);
    await loadThread();

    const prompt = createPromptSession('s1');
    await expect(sendPromptMutation(prompt, 's1').run({ text: 'hi' })).rejects.toThrow('boom');

    expect(cachedEntries()).toHaveLength(0);
    prompt.dispose();
  });
});
