/**
 * Tests for todo mutation hooks backed by ordito mutations and the server
 * API layer.
 */
import { clearResourceCache, peekResource, resource, resourceKey } from '@orditojs/core';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { NewTodo, Todo } from '@eddo/core-shared';

import { createTodo, deleteTodo, updateTodo } from '../api/http';
import { recentMutations } from './use_recent_mutations';
import {
  useCreateTodoMutation,
  useDeleteTodoMutation,
  useSaveTodoMutation,
  useTodoMutation,
  useToggleCompletionMutation,
  useToggleTimeTrackingMutation,
} from './use_todo_mutations';

vi.mock('../api/http', () => ({
  updateTodo: vi.fn(),
  createTodo: vi.fn(),
  deleteTodo: vi.fn(),
}));

const mockedUpdateTodo = vi.mocked(updateTodo);
const mockedCreateTodo = vi.mocked(createTodo);
const mockedDeleteTodo = vi.mocked(deleteTodo);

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
 * @return the seed fetcher, to count revalidations
 */
async function seedRangeResource(todos: Todo[]) {
  const fetcher = vi.fn(async () => todos);
  const key = resourceKey('todos', 'byDueDate', '2026-01-01', '2026-01-07');
  const source = resource(fetcher, { key });
  await source.refresh();
  return { fetcher, key };
}

describe('useTodoMutation', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('persists updates through updateTodo', async () => {
    const saved = makeTodo({ title: 'Renamed' });
    mockedUpdateTodo.mockResolvedValue(saved);
    const { result } = renderHook(() => useTodoMutation());

    const updated = makeTodo({ title: 'Renamed' });
    await result.current.mutateAsync(updated);

    expect(mockedUpdateTodo).toHaveBeenCalledWith(updated._id, updated);
    expect(recentMutations.has(updated._id)).toBe(true);
  });

  it('rolls back the cache when the server rejects', async () => {
    mockedUpdateTodo.mockRejectedValue(new Error('conflict'));
    const original = makeTodo();
    const { key } = await seedRangeResource([original]);

    const { result } = renderHook(() => useTodoMutation());

    await expect(result.current.mutateAsync(makeTodo({ title: 'Renamed' }))).rejects.toThrow(
      'conflict',
    );

    expect(peekResource<Todo[]>(key)).toEqual([original]);
  });

  it('shows the optimistic update in the cache before the server responds', async () => {
    let resolveUpdate: ((todo: Todo) => void) | undefined;
    mockedUpdateTodo.mockReturnValue(
      new Promise<Todo>((resolve) => {
        resolveUpdate = resolve;
      }),
    );
    const original = makeTodo();
    const { key } = await seedRangeResource([original]);

    const { result } = renderHook(() => useTodoMutation());

    const pending = result.current.mutateAsync(makeTodo({ title: 'Renamed' }));
    await waitFor(() => {
      expect(peekResource<Todo[]>(key)?.[0]?.title).toBe('Renamed');
    });

    resolveUpdate?.(makeTodo({ title: 'Renamed' }));
    await pending;
  });
});

describe('useCreateTodoMutation', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('persists new todos through createTodo', async () => {
    const newTodo: NewTodo = makeTodo();
    delete (newTodo as Partial<Todo>)._rev;
    const saved = makeTodo();
    mockedCreateTodo.mockResolvedValue(saved);
    const { result } = renderHook(() => useCreateTodoMutation());

    await result.current.mutateAsync(newTodo);

    expect(mockedCreateTodo).toHaveBeenCalledWith(newTodo);
    expect(recentMutations.has(saved._id)).toBe(true);
  });
});

describe('useDeleteTodoMutation', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('deletes through deleteTodo and removes the todo optimistically', async () => {
    mockedDeleteTodo.mockResolvedValue(undefined);
    const keep = makeTodo({ _id: 'todo-2', title: 'Keep' });
    const { key } = await seedRangeResource([makeTodo(), keep]);

    const { result } = renderHook(() => useDeleteTodoMutation());

    await result.current.mutateAsync(makeTodo());

    expect(mockedDeleteTodo).toHaveBeenCalledWith('todo-1');
    expect(peekResource<Todo[]>(key)).toEqual([keep]);
  });

  it('restores the cache when deletion fails', async () => {
    mockedDeleteTodo.mockRejectedValue(new Error('not found'));
    const keep = makeTodo({ _id: 'todo-2', title: 'Keep' });
    const { fetcher, key } = await seedRangeResource([makeTodo(), keep]);

    const { result } = renderHook(() => useDeleteTodoMutation());

    await expect(result.current.mutateAsync(makeTodo())).rejects.toThrow('not found');
    expect(peekResource<Todo[]>(key)).toEqual([makeTodo(), keep]);

    // The rollback revalidates the entry with its own fetcher
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  });
});

describe('useSaveTodoMutation', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('updates and creates the repeat successor on completion change', async () => {
    const saved = makeTodo({ completed: '2026-01-05T10:00:00.000Z' });
    mockedUpdateTodo.mockResolvedValue(saved);
    mockedCreateTodo.mockResolvedValue(saved);
    const { result } = renderHook(() => useSaveTodoMutation());

    const originalTodo = makeTodo();
    const completedTodo = makeTodo({ completed: '2026-01-05T10:00:00.000Z', repeat: 7 });
    await result.current.mutateAsync({ todo: completedTodo, originalTodo });

    expect(mockedUpdateTodo).toHaveBeenCalledWith(completedTodo._id, completedTodo);
    expect(mockedCreateTodo).toHaveBeenCalledTimes(1);
    expect(mockedCreateTodo.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        repeat: 7,
        due: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        completed: null,
        active: {},
      }),
    );
  });

  it('skips repeat successor creation when completion is unchanged', async () => {
    mockedUpdateTodo.mockResolvedValue(makeTodo());
    const { result } = renderHook(() => useSaveTodoMutation());

    const todo = makeTodo({ repeat: 7 });
    await result.current.mutateAsync({ todo, originalTodo: todo });

    expect(mockedUpdateTodo).toHaveBeenCalled();
    expect(mockedCreateTodo).not.toHaveBeenCalled();
  });
});

describe('useToggleCompletionMutation', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('marks a todo complete and creates the repeat successor', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    mockedCreateTodo.mockResolvedValue(makeTodo());
    const { result } = renderHook(() => useToggleCompletionMutation());

    const saved = await result.current.mutateAsync(makeTodo({ repeat: 7 }));

    expect(saved.completed).not.toBeNull();
    expect(mockedCreateTodo).toHaveBeenCalledTimes(1);
  });

  it('uncompletes without creating a repeat successor', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    const { result } = renderHook(() => useToggleCompletionMutation());

    const saved = await result.current.mutateAsync(
      makeTodo({ repeat: 7, completed: '2026-01-05T10:00:00.000Z' }),
    );

    expect(saved.completed).toBeNull();
    expect(mockedCreateTodo).not.toHaveBeenCalled();
  });
});

describe('useToggleTimeTrackingMutation', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('starts tracking when no entry is running', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    const { result } = renderHook(() => useToggleTimeTrackingMutation());

    const todo = makeTodo();
    const saved = await result.current.mutateAsync(todo);

    expect(Object.values(saved.active)).toEqual([null]);
    expect(mockedUpdateTodo).toHaveBeenCalled();
  });

  it('stops the running entry', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    const { result } = renderHook(() => useToggleTimeTrackingMutation());

    const runningAt = '2026-01-05T09:00:00.000Z';
    const saved = await result.current.mutateAsync(makeTodo({ active: { [runningAt]: null } }));

    expect(saved.active[runningAt]).not.toBeNull();
  });
});
