/**
 * Tests for the activities resource: window building, client-side expansion,
 * keyed fetch, and duration aggregates.
 */
import { clearResourceCache, peekResource } from '@orditojs/core';
import { waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Activity, type Todo } from '@eddo/core-shared';

import {
  activitiesResource,
  activityWindow,
  durationsByContext,
  durationsByContextAndDate,
  expandActivities,
} from './activities';

function makeTodo(id: string, active: Todo['active'], context = 'work'): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active,
    completed: null,
    context,
    description: '',
    due: '2026-12-22',
    link: null,
    repeat: null,
    tags: [],
    title: `todo ${id}`,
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

describe('activityWindow', () => {
  it('spans timezone-local day boundaries in UTC', () => {
    const window = activityWindow('2026-12-21', '2026-12-22', 'UTC');
    expect(window.startKey).toBe('2026-12-21T00:00:00.000Z');
    expect(window.endKey).toBe('2026-12-22T23:59:59.999Z');
  });
});

describe('expandActivities', () => {
  const window = {
    startKey: '2026-12-20T00:00:00.000Z',
    endKey: '2026-12-23T23:59:59.999Z',
  };

  it('keeps entries overlapping the window and drops the rest', () => {
    const todo = makeTodo('a', {
      '2026-12-21T09:00:00.000Z': '2026-12-21T10:00:00.000Z',
      '2026-12-01T09:00:00.000Z': '2026-12-01T10:00:00.000Z',
    });
    const activities = expandActivities([todo], window);
    expect(activities).toHaveLength(1);
    expect(activities[0]?.from).toBe('2026-12-21T09:00:00.000Z');
    expect(activities[0]?.to).toBe('2026-12-21T10:00:00.000Z');
  });

  it('treats open entries as running until now', () => {
    const todo = makeTodo('a', { '2026-12-21T09:00:00.000Z': null });
    const activities = expandActivities([todo], window);
    expect(activities).toHaveLength(1);
    expect(activities[0]?.to).toBeNull();
  });

  it('sorts entries by start time ascending', () => {
    const todo = makeTodo('a', {
      '2026-12-22T09:00:00.000Z': '2026-12-22T10:00:00.000Z',
      '2026-12-21T09:00:00.000Z': '2026-12-21T10:00:00.000Z',
    });
    const activities = expandActivities([todo], window);
    expect(activities.map((activity) => activity.from)).toEqual([
      '2026-12-21T09:00:00.000Z',
      '2026-12-22T09:00:00.000Z',
    ]);
  });
});

describe('activitiesResource', () => {
  it('fetches and expands overlapping todos under a stable key', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL) =>
      jsonResponse({
        todos: [makeTodo('a', { '2026-12-21T09:00:00.000Z': '2026-12-21T10:00:00.000Z' })],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const activities = activitiesResource('2026-12-21', '2026-12-22', 'UTC');
    await activities.refresh();
    await waitFor(() => peekResource<Activity[]>(activities.key) !== undefined);

    expect(fetchMock.mock.calls[0]?.[0]).toContain('/api/todos/activities?');
    const data = peekResource<Activity[]>(activities.key);
    expect(data).toHaveLength(1);
    expect(data?.[0]?.id).toBe('a');
  });
});

describe('duration aggregates', () => {
  const activities: Activity[] = [
    {
      doc: makeTodo('a', {}, 'work'),
      from: '2026-12-21T09:00:00.000Z',
      id: 'a',
      to: '2026-12-21T10:00:00.000Z',
    },
    {
      doc: makeTodo('b', {}, 'work'),
      from: '2026-12-22T09:00:00.000Z',
      id: 'b',
      to: '2026-12-22T09:30:00.000Z',
    },
    {
      doc: makeTodo('c', {}, 'home'),
      from: '2026-12-21T09:00:00.000Z',
      id: 'c',
      to: '2026-12-21T09:15:00.000Z',
    },
  ];

  it('aggregates formatted durations per context', () => {
    const durations = durationsByContext(activities);
    expect(durations['work']).toBe('1h 30m');
    expect(durations['home']).toBe('15m');
  });

  it('aggregates formatted durations per context and date', () => {
    const durations = durationsByContextAndDate(activities);
    expect(durations.get('work')?.get('2026-12-21')).toBe('1h');
    expect(durations.get('work')?.get('2026-12-22')).toBe('30m');
    expect(durations.get('home')?.get('2026-12-21')).toBe('15m');
  });
});
