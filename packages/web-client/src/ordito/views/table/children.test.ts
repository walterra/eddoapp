/**
 * Tests for the children resource and subtask counting.
 */
import { clearResourceCache, peekResource, resourceKey } from '@orditojs/core';
import { waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { childTodosResource, childrenKey, countSubtasks } from './children';

function makeChild(id: string, parentId: string, completed: string | null = null): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active: {},
    completed,
    context: 'work',
    description: '',
    due: '2026-12-28',
    link: null,
    parentId,
    repeat: null,
    tags: [],
    title: id,
    version: 'alpha4',
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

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

describe('childrenKey', () => {
  it('sorts parent ids so key order is stable', () => {
    expect(childrenKey(['b', 'a'])).toBe(resourceKey('todos', 'children', 'a,b'));
    expect(childrenKey(['a', 'b'])).toBe(resourceKey('todos', 'children', 'a,b'));
  });
});

describe('childTodosResource', () => {
  it('fetches children for the parent batch', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ todos: [makeChild('c1', 'p1'), makeChild('c2', 'p1')] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const todos = childTodosResource(['p1']);
    const state = await todos.refresh();

    expect(state.data).toHaveLength(2);
    expect(fetchMock.mock.calls[0]?.[0]).toContain('/api/todos/children?parents=p1');
  });

  it('returns an empty batch without fetching for no parents', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const todos = childTodosResource([]);
    const state = await todos.refresh();

    expect(state.data).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exposes children state through the keyed cache', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: [makeChild('c1', 'p1')] })),
    );

    const todos = childTodosResource(['p1']);
    void todos.refresh();
    await waitFor(() => todos().data !== undefined);

    expect(peekResource<Todo[]>(childrenKey(['p1']))).toHaveLength(1);
  });
});

describe('countSubtasks', () => {
  it('counts completed and total per parent, skipping orphans', () => {
    const children = [
      makeChild('c1', 'p1', '2026-12-27'),
      makeChild('c2', 'p1'),
      makeChild('orphan', '', '2026-12-27'),
    ];

    const counts = countSubtasks(children);

    expect(counts.get('p1')).toEqual({ total: 2, completed: 1 });
    expect(counts.has('')).toBe(false);
  });

  it('returns an empty map for no children', () => {
    expect(countSubtasks([])).toEqual(new Map());
  });
});
