import { clearResourceCache, updateResource } from '@orditojs/core';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { todosRangeKey } from '../ordito/todo_resources';
import { useTodosByDateRange } from './use_todos_by_date_range';

vi.mock('../api/http', () => ({
  apiRequest: vi.fn(),
  getAuthToken: vi.fn(() => 'token'),
}));

import { apiRequest } from '../api/http';

const createTodo = (id: string, due: string): Todo =>
  ({
    _id: id,
    due,
    title: `Todo ${id}`,
  }) as Todo;

describe('useTodosByDateRange', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
  });

  it('fetches todos for the requested range from the server', async () => {
    vi.mocked(apiRequest).mockResolvedValue({
      todos: [createTodo('todo-1', '2026-01-05'), createTodo('todo-2', '2026-01-07')],
    });

    const { result } = renderHook(() =>
      useTodosByDateRange({
        endDate: '2026-01-11',
        startDate: '2026-01-05',
      }),
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toHaveLength(2);
    expect(apiRequest).toHaveBeenCalledWith('/api/todos?start=2026-01-05&end=2026-01-11', {
      signal: expect.any(AbortSignal),
    });
  });

  it('does not fetch when disabled', () => {
    const { result } = renderHook(() =>
      useTodosByDateRange({
        endDate: '2026-01-11',
        enabled: false,
        startDate: '2026-01-05',
      }),
    );

    expect(result.current.data).toBeUndefined();
    expect(result.current.isLoading).toBe(false);
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it('serves cached todos from other ranges as placeholders', async () => {
    // Seed another date range whose todos fall inside the requested range
    updateResource<Todo[]>(todosRangeKey('2026-01-01', '2026-01-02'), () => [
      createTodo('todo-x', '2026-01-06'),
    ]);

    const { result } = renderHook(() =>
      useTodosByDateRange({
        endDate: '2026-01-11',
        startDate: '2026-01-05',
      }),
    );

    expect(result.current.data?.map((todo) => todo._id)).toEqual(['todo-x']);
  });

  it('exposes the fetch error', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new Error('Unauthorized'));

    const { result } = renderHook(() =>
      useTodosByDateRange({
        endDate: '2026-01-11',
        startDate: '2026-01-05',
      }),
    );

    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(result.current.error?.message).toBe('Unauthorized');
  });
});
