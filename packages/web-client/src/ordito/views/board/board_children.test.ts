/**
 * Tests for the children helpers: count aggregation, the per-parent children
 * resource, and the batched subtask-counts resource.
 */
import { clearResourceCache, peekResource } from '@orditojs/core';
import { waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Todo } from '@eddo/core-shared';

import {
  childrenResource,
  countSubtasks,
  subtaskCountsResource,
  type SubtaskCount,
} from './board_children';

function makeChild(id: string, parentId: string, completed: string | null = null): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active: {},
    completed,
    context: 'work',
    description: '',
    due: '2026-12-22',
    link: null,
    parentId,
    repeat: null,
    tags: [],
    title: `child ${id}`,
    version: 'alpha4',
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: vi.fn((key: string) => localStorageMock.store[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageMock.store[key] = value;
  }),
  removeItem: vi.fn(() => {}),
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
  vi.restoreAllMocks();
});

describe('countSubtasks', () => {
  it('counts completed and total children per parent', () => {
    const counts = countSubtasks([
      makeChild('c1', 'p1'),
      makeChild('c2', 'p1', '2026-12-22T10:00:00.000Z'),
      makeChild('c3', 'p2'),
    ]);
    expect(counts.get('p1')).toEqual<SubtaskCount>({ total: 2, completed: 1 });
    expect(counts.get('p2')).toEqual<SubtaskCount>({ total: 1, completed: 0 });
  });

  it('skips orphans without a parentId', () => {
    expect(countSubtasks([makeChild('c1', '')])).toEqual(new Map());
  });
});

describe('childrenResource', () => {
  it("fetches one parent's children sorted by title", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL) =>
      jsonResponse({ todos: [makeChild('c2', 'p1'), makeChild('c1', 'p1')] }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const children = childrenResource('p1');
    await children.refresh();
    await waitFor(() => peekResource<Todo[]>(children.key) !== undefined);

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('parents=p1');
    expect(peekResource<Todo[]>(children.key)?.map((todo) => todo._id)).toEqual(['c1', 'c2']);
  });
});

describe('subtaskCountsResource', () => {
  it('aggregates counts for a batch of parents in one request', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL) =>
      jsonResponse({
        todos: [makeChild('c1', 'p1'), makeChild('c2', 'p2', '2026-12-22T10:00:00.000Z')],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const counts = subtaskCountsResource(['p2', 'p1', 'p1']);
    await counts.refresh();
    await waitFor(() => peekResource<Map<string, SubtaskCount>>(counts.key) !== undefined);

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('parents=p1%2Cp2');
    expect(counts.key).toContain('p1,p2');
    const data = peekResource<Map<string, SubtaskCount>>(counts.key);
    expect(data?.get('p1')).toEqual<SubtaskCount>({ total: 1, completed: 0 });
    expect(data?.get('p2')).toEqual<SubtaskCount>({ total: 1, completed: 1 });
  });

  it('fetches without a request when no parents are given', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const counts = subtaskCountsResource([]);
    await counts.refresh();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(peekResource<Map<string, SubtaskCount>>(counts.key)?.size).toBe(0);
  });
});
