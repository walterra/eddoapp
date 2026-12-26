import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { fetchTodosByDateRange } from '../api/http';
import { useTodosByDateRange } from './use_todos_by_date_range';

vi.mock('../api/http', () => ({
  fetchTodosByDateRange: vi.fn(),
}));

const createTodo = (id: string, due: string): Todo =>
  ({
    _id: id,
    due,
    title: `Todo ${id}`,
  }) as Todo;

describe('useTodosByDateRange', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
      },
    });
    vi.clearAllMocks();
  });

  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);

  it('fetches todos for the requested range from the server', async () => {
    vi.mocked(fetchTodosByDateRange).mockResolvedValue([
      createTodo('todo-1', '2026-01-05'),
      createTodo('todo-2', '2026-01-07'),
    ]);

    const { result } = renderHook(
      () =>
        useTodosByDateRange({
          endDate: '2026-01-11',
          startDate: '2026-01-05',
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toHaveLength(2);
    expect(fetchTodosByDateRange).toHaveBeenCalledWith('2026-01-05', '2026-01-11');
  });

  it('does not fetch when disabled', () => {
    const { result } = renderHook(
      () =>
        useTodosByDateRange({
          enabled: false,
          endDate: '2026-01-11',
          startDate: '2026-01-05',
        }),
      { wrapper },
    );

    expect(result.current.isPending).toBe(true);
    expect(fetchTodosByDateRange).not.toHaveBeenCalled();
  });

  it('uses cached todos from another range as placeholder data', async () => {
    // Keep the fetch pending so the placeholder stays observable
    vi.mocked(fetchTodosByDateRange).mockReturnValue(new Promise(() => {}));

    const cachedTodo = createTodo('todo-1', '2026-01-12');
    queryClient.setQueryData(['todos', 'byDueDate', '2026-01-05', '2026-01-11'], [cachedTodo]);

    const { result } = renderHook(
      () =>
        useTodosByDateRange({
          endDate: '2026-01-12',
          startDate: '2026-01-12',
        }),
      { wrapper },
    );

    expect(result.current.isPlaceholderData).toBe(true);
    expect(result.current.data).toEqual([cachedTodo]);
  });

  it('prefetches adjacent week ranges after the current query settles', async () => {
    vi.mocked(fetchTodosByDateRange).mockResolvedValue([]);

    const { result } = renderHook(
      () =>
        useTodosByDateRange({
          endDate: '2026-01-11',
          startDate: '2026-01-05',
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // requestIdleCallback fallback schedules via setTimeout(100)
    await waitFor(
      () => expect(fetchTodosByDateRange).toHaveBeenCalledWith('2025-12-29', '2026-01-04'),
      { timeout: 3000 },
    );
    expect(fetchTodosByDateRange).toHaveBeenCalledWith('2026-01-12', '2026-01-18');
  });
});
