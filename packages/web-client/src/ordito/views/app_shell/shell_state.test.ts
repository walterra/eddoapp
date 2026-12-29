/**
 * Tests for the shell state: view switching, chat sidebar visibility with
 * preference persistence, hydration, and reset.
 */
import { settle } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createShellState, type ShellState } from './shell_state';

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

let putBodies: Record<string, unknown>[];

/** Mocked server capturing PUT /api/users/preferences bodies. */
function mockApi(): void {
  putBodies = [];
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      putBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
}

let state: ShellState;

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  localStorageMock.store = {};
  mockApi();
  state = createShellState();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('view switching', () => {
  it('starts on the todos view and switches views', async () => {
    expect(state.appView()).toBe('todos');
    state.showView('chat');
    await settle();
    expect(state.appView()).toBe('chat');
    state.showView('profile');
    await settle();
    expect(state.appView()).toBe('profile');
    state.showView('todos');
    await settle();
    expect(state.appView()).toBe('todos');
  });
});

describe('chat sidebar', () => {
  it('toggles open and closed, persisting each flip', async () => {
    state.toggleChatSidebar();
    await settle();
    expect(state.chatSidebarOpen()).toBe(true);
    state.toggleChatSidebar();
    await settle();
    expect(state.chatSidebarOpen()).toBe(false);
    expect(putBodies).toEqual([{ chatSidebarOpen: true }, { chatSidebarOpen: false }]);
  });

  it('open with a session id selects and persists it', async () => {
    state.openChatSidebar('session-9');
    await settle();
    expect(state.chatSidebarOpen()).toBe(true);
    expect(state.chatSidebarSessionId()).toBe('session-9');
    expect(putBodies).toEqual([{ chatSidebarOpen: true, chatSidebarSessionId: 'session-9' }]);
  });

  it('setChatSession persists the selection', async () => {
    state.setChatSession('abc');
    await settle();
    expect(state.chatSidebarSessionId()).toBe('abc');
    expect(putBodies).toEqual([{ chatSidebarSessionId: 'abc' }]);
  });

  it('hydrate applies stored preferences without persisting', async () => {
    state.hydrate({ chatSidebarOpen: true, chatSidebarSessionId: 'stored' });
    await settle();
    expect(state.chatSidebarOpen()).toBe(true);
    expect(state.chatSidebarSessionId()).toBe('stored');
    expect(putBodies).toEqual([]);
  });

  it('reset restores the defaults', async () => {
    state.openChatSidebar('x');
    state.showView('chat');
    state.reset();
    await settle();
    expect(state.chatSidebarOpen()).toBe(false);
    expect(state.chatSidebarSessionId()).toBeNull();
    expect(state.appView()).toBe('todos');
  });
});
