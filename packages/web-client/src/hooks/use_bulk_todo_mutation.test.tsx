/**
 * Tests for the bulk todo mutation hook.
 */
import { clearResourceCache, peekResource, resource, resourceKey } from '@orditojs/core';
import { renderHook, waitFor } from '@testing-library/react';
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

/**
 * Seeds a settled date-range resource with the given todos.
 *
 * @param todos initial cached todos for the seeded range
 * @return the seed fetcher and its resource key
 */
async function seedRangeResource(todos: Todo[]) {
  const fetcher = vi.fn(async () => todos);
  const key = resourceKey('todos', 'byDueDate', '2026-01-01', '2026-01-07');
  const source = resource(fetcher, { key });
  await source.refresh();
  return { fetcher, key };
}

describe('useBulkTodoMutation', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('sends all todos in one bulkUpdateTodos call', async () => {
    const todos = [makeTodo(), makeTodo({ _id: 'todo-2', title: 'Second' })];
    mockedBulkUpdateTodos.mockResolvedValue({ updated: todos, failed: [] });
    const { result } = renderHook(() => useBulkTodoMutation());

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
    const { result } = renderHook(() => useBulkTodoMutation());

    const outcome = await result.current.mutateAsync(todos);

    expect(outcome.failed).toHaveLength(1);
    expect(outcome.failed[0].id).toBe('todo-2');
    expect(outcome.failed[0].error).toBeInstanceOf(Error);
    expect(outcome.failed[0].error.message).toBe('server rejected');
  });

  it('rolls back optimistic cache updates when the request fails', async () => {
    mockedBulkUpdateTodos.mockRejectedValue(new Error('network down'));
    const original = makeTodo();
    const { fetcher, key } = await seedRangeResource([original]);

    const { result } = renderHook(() => useBulkTodoMutation());

    await expect(result.current.mutateAsync([makeTodo({ title: 'Renamed' })])).rejects.toThrow(
      'network down',
    );

    expect(peekResource<Todo[]>(key)).toEqual([original]);
    // The rollback revalidates the entry with its own fetcher
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  });
});
