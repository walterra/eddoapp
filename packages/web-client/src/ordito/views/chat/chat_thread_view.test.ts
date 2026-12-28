/**
 * Tests for the ordito chat thread view: initial load, optimistic send,
 * streamed reply rendering, and rollback on failure. The prompt response is
 * gated and its SSE body is stepped chunk by chunk so the transient states
 * (optimistic append, streaming tail) are deterministic.
 */
import { clearResourceCache, peekResource } from '@orditojs/core';
import { render, settle, userEvent, waitFor } from '@orditojs/core/testing';
import { clearMarkdownCache } from '@orditojs/markdown';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionEntry, SessionMessageEntry } from '@eddo/core-shared';

import { chatThreadKey, type ChatThread } from './chat_api';
import { createChatThreadView, type ChatThreadView } from './chat_thread_view';

const SESSION_ID = 's1';

function userEntry(id: string, text: string): SessionMessageEntry {
  return {
    type: 'message',
    id,
    parentId: null,
    timestamp: '2026-01-01T00:00:00.000Z',
    message: { role: 'user', content: text },
  };
}

function assistantEntry(id: string, text: string): SessionMessageEntry {
  return {
    type: 'message',
    id,
    parentId: null,
    timestamp: '2026-01-01T00:00:00.000Z',
    message: { role: 'assistant', content: [{ type: 'text', text }] },
  };
}

/** SSE RPC event carrying one assistant text delta. */
function deltaEvent(delta: string): string {
  return `data: ${JSON.stringify({
    type: 'message_update',
    assistantMessageEvent: { type: 'text_delta', delta },
  })}\n\n`;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function threadResponse(): Response {
  return jsonResponse({
    session: {
      _id: SESSION_ID,
      version: 'alpha1',
      username: 'tester',
      containerState: 'running',
      worktreeState: 'ready',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      stats: {
        messageCount: 0,
        userMessageCount: 0,
        assistantMessageCount: 0,
        toolCallCount: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalCost: 0,
      },
    },
    entries: persisted,
  });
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

/** Entries served by the thread GET; the prompt appends the exchange. */
let persisted: SessionEntry[] = [];
let promptsSent = 0;
/** Resolves the gated prompt response (tests open it to let the POST through). */
let openPrompt!: () => void;
/** Fails the prompt response with HTTP 500 instead of streaming. */
let failPrompt = false;
/** Chunk pushers of the open SSE body, set once the response resolves. */
let pushChunk: (chunk: string) => void = () => undefined;
let closeStream: () => void = () => undefined;

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  persisted = [userEntry('u1', 'hello'), assistantEntry('a1', 'earlier reply')];
  promptsSent = 0;
  failPrompt = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.endsWith('/prompt')) return threadResponse();
      // Hold the response until the test opens the gate.
      await new Promise<void>((resolve) => {
        openPrompt = resolve;
      });
      promptsSent += 1;
      if (failPrompt) return jsonResponse({ error: 'nope' }, 500);
      persisted = [
        ...persisted,
        userEntry('u2', 'how are you'),
        assistantEntry('a2', 'How are you?'),
      ];
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          pushChunk = (chunk) => controller.enqueue(encoder.encode(chunk));
          closeStream = () => controller.close();
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }),
  );
});

afterEach(() => {
  clearResourceCache();
  clearMarkdownCache();
  vi.unstubAllGlobals();
});

interface ThreadHandles {
  view: ChatThreadView;
}

/** Renders the thread view and waits for the initial entries to appear. */
async function renderThread(): Promise<{ container: Element; view: ChatThreadView }> {
  const result = render<ThreadHandles>((handles) => {
    const view = createChatThreadView(SESSION_ID);
    handles.collect('view', view);
    return view.result;
  });
  await waitFor(() => result.container.textContent?.includes('earlier reply') ?? false);
  return { container: result.container, view: result.view };
}

function cachedEntries(): SessionEntry[] {
  return peekResource<ChatThread>(chatThreadKey(SESSION_ID))?.entries ?? [];
}

describe('chatThreadView', () => {
  it('renders persisted entries with markdown assistant content', async () => {
    const { container, view } = await renderThread();

    expect(container.querySelectorAll('[data-message-id]')).toHaveLength(2);
    expect(container.textContent).toContain('hello');
    expect(container.textContent).toContain('earlier reply');
    view.dispose();
  });

  it('sends a message optimistically and renders the streamed reply', async () => {
    const { container, view } = await renderThread();
    const textarea = container.querySelector('textarea')!;
    const sendButton = container.querySelector<HTMLButtonElement>('.oc-composer__send')!;

    userEvent.type(textarea, 'how are you');
    await settle();
    userEvent.click(sendButton);
    await settle();

    // The optimistic user message is in the cache and the DOM while the
    // gated prompt is still pending.
    expect(cachedEntries()).toHaveLength(3);
    const streamed = view.messages.peek();
    const optimisticId = streamed[streamed.length - 1]?.id ?? '';
    await waitFor(() => container.querySelector(`[data-message-id="${optimisticId}"]`) !== null);
    expect(sendButton.hasAttribute('disabled')).toBe(true);

    // Let the response through; the SSE body then streams delta by delta.
    openPrompt();
    await settle();
    pushChunk(deltaEvent('How'));
    await settle();
    await waitFor(() => container.querySelector('[data-message-id="streaming-reply"]') !== null);
    expect(container.textContent).toContain('How');

    pushChunk(deltaEvent(' are you?'));
    pushChunk(`data: ${JSON.stringify({ type: 'agent_end' })}\n\n`);
    closeStream();
    await waitFor(() => container.textContent?.includes('How are you?') ?? false);

    // After the stream ends, the persisted exchange replaces the tail.
    await waitFor(() => container.querySelector(`[data-message-id="${optimisticId}"]`) === null);
    expect(promptsSent).toBe(1);
    expect(cachedEntries().map((entry) => entry.id)).toEqual(['u1', 'a1', 'u2', 'a2']);
    expect(view.prompt.stream.status.peek()).toBe('done');
    view.dispose();
  });

  it('rolls the optimistic message back when the prompt fails', async () => {
    failPrompt = true;
    const { container, view } = await renderThread();

    userEvent.type(container.querySelector('textarea')!, 'boom prompt');
    await settle();
    userEvent.click(container.querySelector<HTMLButtonElement>('.oc-composer__send')!);
    await settle();

    // Optimistic while pending, rolled back when the gated 500 lands.
    expect(cachedEntries()).toHaveLength(3);
    openPrompt();
    await waitFor(() => cachedEntries().length === 2);
    await waitFor(() => !(container.textContent?.includes('boom prompt') ?? false));
    view.dispose();
  });
});
