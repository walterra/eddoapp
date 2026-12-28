/**
 * Tests for the docked chat sidebar mount: header callbacks (expand/close),
 * the session-list toggle, selection notifying the host and driving the
 * thread view, and the header title tracking the selected session.
 */
import { clearResourceCache } from '@orditojs/core';
import { userEvent, waitFor } from '@orditojs/core/testing';
import { clearMarkdownCache } from '@orditojs/markdown';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatSession } from '@eddo/core-shared';

import { mountChatSidebar, type ChatSidebarMountOptions } from './mount_chat_sidebar';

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
function dockFetch(): typeof fetch {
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

/** Mounts the dock into a fresh slot and collects the teardown. */
function mountDock(options?: Partial<ChatSidebarMountOptions>) {
  const slot = document.createElement('div');
  document.body.append(slot);
  const handlers = { onSelectSession: vi.fn(), onClose: vi.fn(), onExpand: vi.fn() };
  teardowns.push(
    mountChatSidebar(slot, {
      initialSessionId: null,
      ...handlers,
      ...options,
    }),
  );
  return { slot, handlers };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  vi.stubGlobal('fetch', dockFetch());
});

afterEach(() => {
  for (const teardown of teardowns.splice(0)) teardown();
  localStorageMock.store = {};
  clearResourceCache();
  clearMarkdownCache();
  vi.unstubAllGlobals();
  document.body.textContent = '';
});

describe('mountChatSidebar', () => {
  it('renders the dock, hides the session list, and toggles it', async () => {
    const { slot } = mountDock();

    await waitFor(() => slot.querySelector('[data-testid="chat-dock"]') !== null);
    const list = slot.querySelector('[data-testid="chat-dock"] .oc-chat-dock__list')!;
    expect(list.getAttribute('hidden')).toBe('true');

    userEvent.click(slot.querySelector<HTMLButtonElement>('[data-testid="chat-dock-toggle"]')!);
    await waitFor(() => !list.hasAttribute('hidden'));
    await waitFor(() => slot.textContent?.includes('Alpha') ?? false);
  });

  it('selects a session: notifies the host, loads the thread, updates the title', async () => {
    const { slot, handlers } = mountDock();

    await waitFor(() => slot.querySelector('.oc-chat-session__select') !== null);
    userEvent.click(slot.querySelector<HTMLButtonElement>('.oc-chat-session__select')!);

    expect(handlers.onSelectSession).toHaveBeenCalledWith('sa');
    await waitFor(() => slot.textContent?.includes('alpha history') ?? false);
    await waitFor(
      () => slot.querySelector('[data-testid="chat-dock-title"]')?.textContent === 'Alpha',
    );
  });

  it('opens with the host-provided session selected', async () => {
    const { slot } = mountDock({ initialSessionId: 'sb' });

    await waitFor(() => slot.textContent?.includes('beta history') ?? false);
    expect(slot.querySelector('[data-testid="chat-empty-hint"]')?.hasAttribute('hidden')).toBe(
      true,
    );
  });

  it('wires the expand and close callbacks', async () => {
    const { slot, handlers } = mountDock();

    await waitFor(() => slot.querySelector('[data-testid="chat-dock"]') !== null);
    userEvent.click(slot.querySelector<HTMLButtonElement>('[data-testid="chat-dock-expand"]')!);
    userEvent.click(slot.querySelector<HTMLButtonElement>('[data-testid="chat-dock-close"]')!);

    expect(handlers.onExpand).toHaveBeenCalledOnce();
    expect(handlers.onClose).toHaveBeenCalledOnce();
  });
});
