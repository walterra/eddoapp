/**
 * Tests for the fullscreen chat page mount: header navigation callbacks,
 * session list rendering, selection driving the thread view, and the
 * localStorage last-session persistence (React ChatPage parity).
 */
import { clearResourceCache } from '@orditojs/core';
import { userEvent, waitFor } from '@orditojs/core/testing';
import { clearMarkdownCache } from '@orditojs/markdown';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatSession } from '@eddo/core-shared';

import { LAST_SESSION_KEY, mountChatPage } from './mount_chat_page';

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

/** Session stubs for the list GET. */
function sessionStub(id: string, name: string): ChatSession {
  return {
    _id: id,
    version: 'alpha1',
    username: 'tester',
    name,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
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

function threadBody(id: string, name: string, marker: string): unknown {
  return {
    session: sessionStub(id, name),
    entries: [
      {
        type: 'message',
        id: `${id}-e1`,
        parentId: null,
        timestamp: '2026-01-01T00:00:00.000Z',
        message: { role: 'user', content: marker },
      },
    ],
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Fetch router: sessions list plus per-session threads. */
function pageFetch(): typeof fetch {
  return (async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    if (url.endsWith('/api/chat/sessions')) {
      return jsonResponse({ sessions: [sessionStub('sa', 'Alpha'), sessionStub('sb', 'Beta')] });
    }
    if (url.endsWith('/api/chat/sessions/sa'))
      return jsonResponse(threadBody('sa', 'Alpha', 'alpha history'));
    if (url.endsWith('/api/chat/sessions/sb'))
      return jsonResponse(threadBody('sb', 'Beta', 'beta history'));
    return jsonResponse({ error: 'not found' });
  }) as unknown as typeof fetch;
}

/** Active mounts so afterEach can tear them down. */
const teardowns: (() => void)[] = [];

function mountPage(slotParent: HTMLElement, options?: { initialSessionId?: string | null }) {
  const slot = document.createElement('div');
  slotParent.append(slot);
  const handlers = { onBack: vi.fn(), onDock: vi.fn(), onProfile: vi.fn(), onLogout: vi.fn() };
  teardowns.push(
    mountChatPage(slot, {
      ...handlers,
      ...(options?.initialSessionId === undefined
        ? {}
        : { initialSessionId: options.initialSessionId }),
    }),
  );
  return { slot, handlers };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  vi.stubGlobal('fetch', pageFetch());
});

afterEach(() => {
  for (const teardown of teardowns.splice(0)) teardown();
  localStorageMock.store = {};
  clearResourceCache();
  clearMarkdownCache();
  vi.unstubAllGlobals();
  document.body.textContent = '';
});

describe('mountChatPage', () => {
  it('renders the session list and opens the thread for the selected session', async () => {
    const { slot } = mountPage(document.body);

    await waitFor(() => slot.textContent?.includes('Alpha') ?? false);
    expect(slot.textContent).toContain('Beta');
    expect(slot.querySelector('[data-testid="chat-empty-hint"]')).toBeTruthy();

    const selects = slot.querySelectorAll<HTMLButtonElement>('.oc-chat-session__select');
    userEvent.click(selects[0]!);

    await waitFor(() => slot.textContent?.includes('alpha history') ?? false);
    expect(slot.textContent).not.toContain('beta history');
    expect(localStorageMock.store[LAST_SESSION_KEY]).toBe('sa');
  });

  it('wires the header navigation callbacks', async () => {
    const { slot, handlers } = mountPage(document.body);

    await waitFor(() => slot.textContent?.includes('Alpha') ?? false);
    userEvent.click(slot.querySelector<HTMLButtonElement>('[data-testid="chat-page-back"]')!);
    userEvent.click(slot.querySelector<HTMLButtonElement>('[data-testid="chat-page-dock"]')!);
    userEvent.click(slot.querySelector<HTMLButtonElement>('[data-testid="chat-page-profile"]')!);
    userEvent.click(slot.querySelector<HTMLButtonElement>('[data-testid="chat-page-logout"]')!);

    expect(handlers.onBack).toHaveBeenCalledOnce();
    expect(handlers.onDock).toHaveBeenCalledOnce();
    expect(handlers.onProfile).toHaveBeenCalledOnce();
    expect(handlers.onLogout).toHaveBeenCalledOnce();
  });

  it('restores the stored last session on mount', async () => {
    localStorageMock.store[LAST_SESSION_KEY] = 'sb';
    const { slot } = mountPage(document.body);

    await waitFor(() => slot.textContent?.includes('beta history') ?? false);
    expect(slot.textContent).not.toContain('alpha history');
  });

  it('honors an explicit initial session over storage', async () => {
    localStorageMock.store[LAST_SESSION_KEY] = 'sb';
    const { slot } = mountPage(document.body, { initialSessionId: 'sa' });

    await waitFor(() => slot.textContent?.includes('alpha history') ?? false);
    expect(slot.textContent).not.toContain('beta history');
  });
});
