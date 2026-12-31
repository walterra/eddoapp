/**
 * Tests for the time-tracking toggle mutation: the pure active-map flip and
 * the optimistic mutation (server call, active-ids cache write, rollback).
 */
import { clearResourceCache, peekResource, updateResource } from '@orditojs/core';
import { settle } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Todo } from '@eddo/core-shared';

import { activeIdsKey, todosRangeKey } from '../../todo_resources';
import { authState } from '../../views/auth/auth_state';
import {
  applyTimeTrackingToggle,
  hasRunningTracker,
  toggleTimeTrackingMutation,
} from './time_tracking';

function makeTodo(id: string, active: Todo['active'] = {}): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active,
    completed: null,
    context: 'work',
    description: '',
    due: '2026-12-22',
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
  authState.logout();
  localStorageMock.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Seeds a valid (unexpired) JWT so audit-log writes actually post. */
function seedValidAuthToken(): void {
  const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }));
  localStorageMock.setItem(
    'authToken',
    JSON.stringify({ token: `header.${payload}.sig`, username: 'tester' }),
  );
  authState.hydrate();
}

/** Collects the audit POST bodies issued through fetch. */
function auditBodies(fetchMock: ReturnType<typeof vi.fn>): unknown[] {
  return fetchMock.mock.calls
    .filter(([url, init]) => String(url).includes('/api/audit-log') && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init?.body)));
}

describe('applyTimeTrackingToggle', () => {
  it('starts tracking when no entry runs', () => {
    const updated = applyTimeTrackingToggle(makeTodo('a'), '2026-12-22T10:00:00.000Z');
    expect(updated.active).toEqual({ '2026-12-22T10:00:00.000Z': null });
    expect(hasRunningTracker(updated)).toBe(true);
  });

  it('starts tracking when every entry is finished', () => {
    const todo = makeTodo('a', { '2026-12-21T09:00:00.000Z': '2026-12-21T10:00:00.000Z' });
    const updated = applyTimeTrackingToggle(todo, '2026-12-22T10:00:00.000Z');
    expect(Object.keys(updated.active)).toHaveLength(2);
    expect(hasRunningTracker(updated)).toBe(true);
  });

  it('stamps the running entry when stopping', () => {
    const todo = makeTodo('a', { '2026-12-22T09:00:00.000Z': null });
    const updated = applyTimeTrackingToggle(todo, '2026-12-22T11:30:00.000Z');
    expect(updated.active).toEqual({ '2026-12-22T09:00:00.000Z': '2026-12-22T11:30:00.000Z' });
    expect(hasRunningTracker(updated)).toBe(false);
  });

  it('does not mutate the input todo', () => {
    const todo = makeTodo('a');
    applyTimeTrackingToggle(todo);
    expect(todo.active).toEqual({});
  });
});

describe('toggleTimeTrackingMutation', () => {
  it('PUTs the toggled todo and flips the active-ids cache optimistically', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse(makeTodo('a')),
    );
    vi.stubGlobal('fetch', fetchMock);
    updateResource<string[]>(activeIdsKey(), () => []);
    const resource = toggleTimeTrackingMutation();

    const pending = resource.run({ todo: makeTodo('a') });
    // Optimistic write lands before the server answers.
    expect(peekResource<string[]>(activeIdsKey())).toEqual(['a']);
    await pending;
    await settle();

    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(putCall).toBeDefined();
    expect(String(putCall![0])).toContain('/api/todos/a');
    const body = JSON.parse(String(putCall![1]?.body)) as Todo;
    expect(hasRunningTracker(body)).toBe(true);
  });

  it('removes the id from the active-ids cache when stopping', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => jsonResponse(makeTodo('a'))),
    );
    updateResource<string[]>(activeIdsKey(), () => ['a']);
    const resource = toggleTimeTrackingMutation();

    await resource.run({ todo: makeTodo('a', { '2026-12-22T09:00:00.000Z': null }) });
    await settle();

    expect(peekResource<string[]>(activeIdsKey())).toEqual([]);
  });

  it('rolls back the optimistic active-ids write on server failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
        jsonResponse({ error: 'conflict' }, 409),
      ),
    );
    updateResource<string[]>(activeIdsKey(), () => []);
    const resource = toggleTimeTrackingMutation();

    const pending = resource.run({ todo: makeTodo('a') });
    expect(peekResource<string[]>(activeIdsKey())).toEqual(['a']);
    await expect(pending).rejects.toThrow();
    await settle();

    expect(peekResource<string[]>(activeIdsKey())).toEqual([]);
  });

  it('stops the cached running entry when the click todo is stale', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse(makeTodo('a')),
    );
    vi.stubGlobal('fetch', fetchMock);
    const rangeKey = todosRangeKey('2026-12-21', '2026-12-27');
    updateResource<Todo[]>(rangeKey, () => [makeTodo('a', { '2026-12-22T09:00:00.000Z': null })]);

    await toggleTimeTrackingMutation().run({ todo: makeTodo('a') });
    await settle();

    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    const body = JSON.parse(String(putCall?.[1]?.body)) as Todo;
    expect(Object.keys(body.active)).toEqual(['2026-12-22T09:00:00.000Z']);
    expect(Object.values(body.active).every((value) => typeof value === 'string')).toBe(true);
  });

  it('patches the cached range todo with the toggled active map', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => jsonResponse(makeTodo('a'))),
    );
    const rangeKey = todosRangeKey('2026-12-21', '2026-12-27');
    updateResource<Todo[]>(rangeKey, () => [makeTodo('a')]);

    const pending = toggleTimeTrackingMutation().run({ todo: makeTodo('a') });
    const cached = peekResource<Todo[]>(rangeKey);
    expect(Object.values(cached?.[0]?.active ?? {})).toEqual([null]);
    await pending;
  });

  it('posts a time_tracking_start audit entry through the audited path', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse(makeTodo('a')),
    );
    vi.stubGlobal('fetch', fetchMock);
    seedValidAuthToken();

    await toggleTimeTrackingMutation().run({ todo: makeTodo('a') });
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const audits = auditBodies(fetchMock);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'time_tracking_start', entityId: 'a' });
  });

  it('posts a time_tracking_stop audit entry when stopping', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse(makeTodo('a')),
    );
    vi.stubGlobal('fetch', fetchMock);
    seedValidAuthToken();

    await toggleTimeTrackingMutation().run({
      todo: makeTodo('a', { '2026-12-22T09:00:00.000Z': null }),
    });
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 10));

    const audits = auditBodies(fetchMock);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ action: 'time_tracking_stop', entityId: 'a' });
  });

  it('leaves the pre-run cache value untouched when no run happens', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => jsonResponse(makeTodo('a'))),
    );
    updateResource<string[]>(activeIdsKey(), () => ['other']);
    const resource = toggleTimeTrackingMutation();

    await resource.run({ todo: makeTodo('b') });
    await settle();

    expect(peekResource<string[]>(activeIdsKey())).toEqual(['other', 'b']);
  });
});
