/**
 * Tests for the ordito todo resource layer.
 */
import { clearResourceCache, peekResource } from '@orditojs/core';
import { waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import {
  activeIdsKey,
  activeTodoIdsResource,
  contextsKey,
  contextsResource,
  deleteTodoMutation,
  todosInRange,
  todosRangeKey,
  toggleCompletedMutation,
  updateTodoMutation,
} from './todo_resources';

function makeTodo(id: string, completed: string | null = null): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active: {},
    completed,
    context: 'work',
    description: '',
    due: '2026-12-28',
    link: null,
    repeat: null,
    tags: [],
    title: `todo ${id}`,
    version: 'alpha4',
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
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

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  clearResourceCache();
  vi.unstubAllGlobals();
});

describe('todosInRange', () => {
  it('fetches range todos into a keyed cache entry', async () => {
    const todos = [makeTodo('a'), makeTodo('b')];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos })),
    );

    const range = todosInRange('2026-12-21', '2026-12-28');
    await range.refresh();
    await waitFor(
      () => peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28')) !== undefined,
    );

    expect(peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28'))).toEqual(todos);
  });

  it('shares one cache entry per range across call sites', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ todos: [makeTodo('a')] }));
    vi.stubGlobal('fetch', fetchMock);

    const range = todosInRange('2026-12-21', '2026-12-28');
    await range.refresh();
    await waitFor(
      () => peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28')) !== undefined,
    );
    expect(peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28'))).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('aggregation resources', () => {
  it('caches contexts and tags under their keys', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/contexts')) return jsonResponse({ contexts: ['work', 'home'] });
        if (url.endsWith('/tags')) return jsonResponse({ tags: ['urgent'] });
        return jsonResponse({}, 404);
      }),
    );

    const contexts = contextsResource();
    (await import('./todo_resources')).tagsResource();
    await contexts.refresh();
    await waitFor(() => peekResource<string[]>(contextsKey()) !== undefined);

    expect(peekResource<string[]>(contextsKey())).toEqual(['work', 'home']);
  });

  it('caches active tracker ids', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ ids: ['t1'] })),
    );
    const active = activeTodoIdsResource();
    await active.refresh();
    await waitFor(() => peekResource<string[]>(activeIdsKey()) !== undefined);
    expect(peekResource<string[]>(activeIdsKey())).toEqual(['t1']);
  });
});

describe('mutations', () => {
  it('optimistically toggles completion across cached ranges and rolls back on error', async () => {
    const todo = makeTodo('a');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: [todo] })),
    );
    const range = todosInRange('2026-12-21', '2026-12-28');
    await range.refresh();
    await waitFor(
      () => peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28')) !== undefined,
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'conflict' }, 409)),
    );

    const run = toggleCompletedMutation().run({ todo });
    // Optimistic write lands immediately, before the server answers.
    expect(
      peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28'))?.[0]?.completed,
    ).not.toBeNull();

    await expect(run).rejects.toThrow();
    // Failure rolls the cache back to the pre-run snapshot.
    expect(
      peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28'))?.[0]?.completed,
    ).toBeNull();
  });

  it('optimistically updates a todo title', async () => {
    const todo = makeTodo('a');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: [todo] })),
    );
    const range = todosInRange('2026-12-21', '2026-12-28');
    await range.refresh();
    await waitFor(
      () => peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28')) !== undefined,
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ ...todo, title: 'new title' })),
    );
    await updateTodoMutation().run({ ...todo, title: 'new title' });

    expect(peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28'))?.[0]?.title).toBe(
      'new title',
    );
  });

  it('strips server-managed fields from every todo PUT body', async () => {
    const todo = makeTodo('a');
    const bodies: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'PUT') bodies.push(JSON.parse(String(init.body)));
        return jsonResponse({ ...todo, title: 'new title', completed: '2026-12-28T10:00:00Z' });
      }),
    );

    await updateTodoMutation().run({ ...todo, title: 'new title' });
    await toggleCompletedMutation().run({ todo });

    expect(bodies).toHaveLength(2);
    for (const body of bodies) {
      expect(Object.keys(body as Record<string, unknown>)).not.toContain('_id');
      expect(Object.keys(body as Record<string, unknown>)).not.toContain('_rev');
    }
    expect(bodies[0]).toEqual({
      active: {},
      completed: null,
      context: 'work',
      description: '',
      due: '2026-12-28',
      link: null,
      repeat: null,
      tags: [],
      title: 'new title',
      version: 'alpha4',
    });
    expect((bodies[1] as { completed: string | null }).completed).not.toBeNull();
  });

  it('optimistically removes a deleted todo', async () => {
    const todo = makeTodo('a');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: [todo, makeTodo('b')] })),
    );
    const range = todosInRange('2026-12-21', '2026-12-28');
    await range.refresh();
    await waitFor(
      () => peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28')) !== undefined,
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    await deleteTodoMutation().run('a');

    const cached = peekResource<Todo[]>(todosRangeKey('2026-12-21', '2026-12-28'));
    expect(cached?.map((t) => t._id)).toEqual(['b']);
  });
});
