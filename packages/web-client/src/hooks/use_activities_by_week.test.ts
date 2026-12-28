import { clearResourceCache } from '@orditojs/core';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';
import { getUtcRangeForTimeZoneDate } from '@eddo/core-shared';

import { fetchActivityTodos } from '../api/http';
import { useActivitiesByWeek } from './use_activities_by_week';

vi.mock('../api/http', () => ({
  fetchActivityTodos: vi.fn(),
}));

/** Builds an alpha4 todo fixture with the given activity entries */
const activityTodo = (active: Record<string, string | null>): Todo => ({
  _id: 'todo-1',
  _rev: '1-abc',
  active,
  completed: null,
  context: 'work',
  description: '',
  due: '2026-01-05',
  link: null,
  repeat: null,
  tags: [],
  title: 'Test todo',
  version: 'alpha4',
});

describe('useActivitiesByWeek', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
  });

  it('expands activity entries within the requested UTC week', async () => {
    vi.mocked(fetchActivityTodos).mockResolvedValue([
      activityTodo({
        '2026-01-04T22:00:00.000Z': '2026-01-04T23:00:00.000Z',
        '2026-01-05T09:00:00.000Z': '2026-01-05T10:00:00.000Z',
        '2026-02-01T10:00:00.000Z': '2026-02-01T11:00:00.000Z',
      }),
    ]);

    const { result } = renderHook(() =>
      useActivitiesByWeek({
        endDate: '2026-01-11',
        startDate: '2026-01-05',
        timeZone: 'UTC',
      }),
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toHaveLength(1);
    expect(result.current.data?.[0]?.from).toBe('2026-01-05T09:00:00.000Z');
    expect(result.current.data?.[0]?.to).toBe('2026-01-05T10:00:00.000Z');
    expect(result.current.data?.[0]?.id).toBe('todo-1');
    expect(fetchActivityTodos).toHaveBeenCalledOnce();
    const startWindow = getUtcRangeForTimeZoneDate('2026-01-05', 'UTC');
    const endWindow = getUtcRangeForTimeZoneDate('2026-01-11', 'UTC');
    expect(fetchActivityTodos).toHaveBeenCalledWith(startWindow.start, endWindow.end);
  });

  it('sorts expanded activities by start time ascending', async () => {
    vi.mocked(fetchActivityTodos).mockResolvedValue([
      activityTodo({
        '2026-01-07T08:00:00.000Z': '2026-01-07T09:00:00.000Z',
        '2026-01-05T08:00:00.000Z': '2026-01-05T09:00:00.000Z',
      }),
    ]);

    const { result } = renderHook(() =>
      useActivitiesByWeek({
        endDate: '2026-01-11',
        startDate: '2026-01-05',
        timeZone: 'UTC',
      }),
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.map((activity) => activity.from)).toEqual([
      '2026-01-05T08:00:00.000Z',
      '2026-01-07T08:00:00.000Z',
    ]);
  });

  it('does not fetch when disabled', () => {
    const { result } = renderHook(() =>
      useActivitiesByWeek({
        endDate: '2026-01-11',
        enabled: false,
        startDate: '2026-01-05',
        timeZone: 'UTC',
      }),
    );

    expect(result.current.data).toBeUndefined();
    expect(fetchActivityTodos).not.toHaveBeenCalled();
  });
});
