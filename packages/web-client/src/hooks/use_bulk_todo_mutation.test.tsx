/**
 * Tests for the bulk todo mutation hook.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { bulkUpdateTodos } from '../api/http';
import { useBulkTodoMutation } from './use_bulk_todo_mutation';
import { recentMutations } from './use_recent_mutations';

vi.mock('../api/http', () => ({
  bulkUpdateTodos: vi.fn(),
}));

const mockedBulkUpdateTodos = vi.mocked(bulkUpdateTodos);

/** Builds a test todo with overrides. */
function makeTodo(overrides: Partial<Todo> = {}): Todo {
  return {
    _id: 'todo-1',
    _rev: '1-abc',
    title: 'Test todo',
    description: '',
    context: 'work',
    tags: [],
    due: '2026-01-05',
    completed: null,
    active: {},
    link: null,
    repeat: null,
    version: 'alpha4',
    ...overrides,
  };
}

/** Builds a wrapper component providing a fresh QueryClient. */
function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

const QUERY_KEY = ['todos', 'byDueDate', '2026-01-01', '2026-01-07'] as const;

describe('useBulkTodoMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('sends all todos in one bulkUpdateTodos call', async () => {
    const todos = [makeTodo(), makeTodo({ _id: 'todo-2', title: 'Second' })];
    mockedBulkUpdateTodos.mockResolvedValue({ updated: todos, failed: [] });
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useBulkTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const outcome = await result.current.mutateAsync(todos);

    expect(mockedBulkUpdateTodos).toHaveBeenCalledTimes(1);
    expect(mockedBulkUpdateTodos).toHaveBeenCalledWith(todos);
    expect(outcome.updated).toHaveLength(2);
    expect(outcome.failed).toHaveLength(0);
    expect(recentMutations.has('todo-1')).toBe(true);
    expect(recentMutations.has('todo-2')).toBe(true);
  });

  it('maps failed entries to Error objects', async () => {
    const todos = [makeTodo(), makeTodo({ _id: 'todo-2' })];
    mockedBulkUpdateTodos.mockResolvedValue({
      updated: [todos[0]],
      failed: [{ id: 'todo-2', error: 'server rejected' }],
    });
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useBulkTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const outcome = await result.current.mutateAsync(todos);

    expect(outcome.failed).toHaveLength(1);
    expect(outcome.failed[0].id).toBe('todo-2');
    expect(outcome.failed[0].error).toBeInstanceOf(Error);
    expect(outcome.failed[0].error.message).toBe('server rejected');
  });

  it('rolls back optimistic cache updates when the request fails', async () => {
    mockedBulkUpdateTodos.mockRejectedValue(new Error('network down'));
    const queryClient = new QueryClient();
    const original = makeTodo();
    queryClient.setQueryData([...QUERY_KEY], [original]);

    const { result } = renderHook(() => useBulkTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    await expect(result.current.mutateAsync([makeTodo({ title: 'Renamed' })])).rejects.toThrow(
      'network down',
    );

    await waitFor(() => {
      expect(queryClient.getQueryData<Todo[]>([...QUERY_KEY])).toEqual([original]);
    });
  });
});
