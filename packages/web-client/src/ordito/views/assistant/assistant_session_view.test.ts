/**
 * Tests for the ordito assistant workspace view: session list, selection,
 * new-session creation, and panel history hydration per selected session.
 */
import type { TemplateResult } from '@orditojs/core';
import { clearResourceCache } from '@orditojs/core';
import { render, userEvent, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatSession } from '@eddo/core-shared';

import {
  createAssistantWorkspaceView,
  type AssistantWorkspaceView,
} from './assistant_session_view';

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

/** A session stub for the list GET. */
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

/** A persisted user entry carrying the thread's marker text. */
function markerEntry(id: string, text: string): unknown {
  return {
    type: 'message',
    id,
    parentId: null,
    timestamp: '2026-01-01T00:00:00.000Z',
    message: { role: 'user', content: text },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Per-session thread bodies served by the fetch router. */
const THREADS: Record<string, { session: ChatSession; entries: unknown[] }> = {
  sa: { session: sessionStub('sa', 'Alpha'), entries: [markerEntry('ea1', 'alpha history')] },
  sb: { session: sessionStub('sb', 'Beta'), entries: [markerEntry('eb1', 'beta history')] },
  sc: { session: sessionStub('sc', 'Gamma'), entries: [markerEntry('ec1', 'gamma history')] },
};

/** Fetch router: sessions list, per-session threads, session creation. */
function workspaceFetch(): { fetch: typeof fetch; state: { created: number } } {
  const state = { created: 0 };
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.endsWith('/api/chat/sessions') && init?.method === 'POST') {
        state.created += 1;
        return jsonResponse({ session: THREADS.sc.session }, 201);
      }
      if (url.endsWith('/api/chat/sessions')) {
        return jsonResponse({
          sessions: [THREADS.sa.session, THREADS.sb.session],
        });
      }
      const sessionId = url.split('/api/chat/sessions/')[1] ?? '';
      const thread = THREADS[sessionId];
      if (thread !== undefined) return jsonResponse(thread);
      return jsonResponse({ error: 'not found' }, 404);
    },
  );
  return { fetch: fetchMock as unknown as typeof fetch, state };
}

/** Tracks workspaces so afterEach can dispose them. */
const workspaces: AssistantWorkspaceView[] = [];

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  for (const workspace of workspaces.splice(0)) workspace.dispose();
  localStorageMock.store = {};
  clearResourceCache();
  vi.unstubAllGlobals();
});

describe('assistant workspace view', () => {
  it('lists sessions and hydrates the panel for the selected session', async () => {
    vi.stubGlobal('fetch', workspaceFetch().fetch);
    const workspace = createAssistantWorkspaceView();
    workspaces.push(workspace);
    const view = render((): TemplateResult => workspace.result);

    await waitFor(() => view.container.textContent?.includes('Alpha') ?? false);
    expect(view.container.textContent).toContain('Beta');
    expect(workspace.selectedSessionId.peek()).toBeUndefined();

    const selects = view.container.querySelectorAll<HTMLButtonElement>('.oc-chat-session__select');
    userEvent.click(selects[0]!);
    await waitFor(() => view.container.textContent?.includes('alpha history') ?? false);
    expect(workspace.selectedSessionId.peek()).toBe('sa');

    userEvent.click(selects[1]!);
    await waitFor(() => view.container.textContent?.includes('beta history') ?? false);
    expect(view.container.textContent).not.toContain('alpha history');
    expect(workspace.selectedSessionId.peek()).toBe('sb');
  });

  it('creates a session from the sidebar and opens it', async () => {
    const router = workspaceFetch();
    vi.stubGlobal('fetch', router.fetch);
    const workspace = createAssistantWorkspaceView();
    workspaces.push(workspace);
    const view = render((): TemplateResult => workspace.result);

    await waitFor(() => view.container.textContent?.includes('Alpha') ?? false);
    userEvent.click(view.container.querySelector<HTMLButtonElement>('.oc-chat-sidebar__new')!);

    await waitFor(() => router.state.created === 1);
    await waitFor(() => view.container.textContent?.includes('gamma history') ?? false);
    expect(workspace.selectedSessionId.peek()).toBe('sc');
  });

  it('starts with the initial session selected', async () => {
    vi.stubGlobal('fetch', workspaceFetch().fetch);
    const workspace = createAssistantWorkspaceView({ initialSessionId: 'sb' });
    workspaces.push(workspace);
    const view = render((): TemplateResult => workspace.result);

    await waitFor(() => view.container.textContent?.includes('beta history') ?? false);
    expect(workspace.selectedSessionId.peek()).toBe('sb');
  });
});
