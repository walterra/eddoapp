/**
 * Tests for todo mutation hooks backed by the server API layer.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type ReactNode } from 'react';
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

/** Builds a wrapper component providing a fresh QueryClient. */
function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

const QUERY_KEY = ['todos', 'byDueDate', '2026-01-01', '2026-01-07'] as const;

describe('useTodoMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('persists updates through updateTodo', async () => {
    const saved = makeTodo({ title: 'Renamed' });
    mockedUpdateTodo.mockResolvedValue(saved);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const updated = makeTodo({ title: 'Renamed' });
    await result.current.mutateAsync(updated);

    expect(mockedUpdateTodo).toHaveBeenCalledWith(updated._id, updated);
    expect(recentMutations.has(updated._id)).toBe(true);
  });

  it('rolls back the cache when the server rejects', async () => {
    mockedUpdateTodo.mockRejectedValue(new Error('conflict'));
    const queryClient = new QueryClient();
    const original = makeTodo();
    queryClient.setQueryData([...QUERY_KEY], [original]);

    const { result } = renderHook(() => useTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    await expect(result.current.mutateAsync(makeTodo({ title: 'Renamed' }))).rejects.toThrow(
      'conflict',
    );

    await waitFor(() => {
      expect(queryClient.getQueryData<Todo[]>([...QUERY_KEY])).toEqual([original]);
    });
  });
});

describe('useCreateTodoMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('persists new todos through createTodo', async () => {
    const newTodo: NewTodo = makeTodo();
    delete (newTodo as Partial<Todo>)._rev;
    const saved = makeTodo();
    mockedCreateTodo.mockResolvedValue(saved);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useCreateTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    await result.current.mutateAsync(newTodo);

    expect(mockedCreateTodo).toHaveBeenCalledWith(newTodo);
    expect(recentMutations.has(saved._id)).toBe(true);
  });
});

describe('useDeleteTodoMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('deletes through deleteTodo and removes the todo optimistically', async () => {
    mockedDeleteTodo.mockResolvedValue(undefined);
    const queryClient = new QueryClient();
    const keep = makeTodo({ _id: 'todo-2', title: 'Keep' });
    queryClient.setQueryData([...QUERY_KEY], [makeTodo(), keep]);

    const { result } = renderHook(() => useDeleteTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    await result.current.mutateAsync(makeTodo());

    expect(mockedDeleteTodo).toHaveBeenCalledWith('todo-1');
    expect(queryClient.getQueryData<Todo[]>([...QUERY_KEY])).toEqual([keep]);
  });

  it('invalidates queries when deletion fails', async () => {
    mockedDeleteTodo.mockRejectedValue(new Error('not found'));
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useDeleteTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    await expect(result.current.mutateAsync(makeTodo())).rejects.toThrow('not found');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['todos'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['activities'] });
  });
});

describe('useSaveTodoMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('updates and creates the repeat successor on completion change', async () => {
    const saved = makeTodo({ completed: '2026-01-05T10:00:00.000Z' });
    mockedUpdateTodo.mockResolvedValue(saved);
    mockedCreateTodo.mockResolvedValue(saved);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useSaveTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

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
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useSaveTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const todo = makeTodo({ repeat: 7 });
    await result.current.mutateAsync({ todo, originalTodo: todo });

    expect(mockedUpdateTodo).toHaveBeenCalled();
    expect(mockedCreateTodo).not.toHaveBeenCalled();
  });
});

describe('useToggleCompletionMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('marks a todo complete and creates the repeat successor', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    mockedCreateTodo.mockResolvedValue(makeTodo());
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useToggleCompletionMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const saved = await result.current.mutateAsync(makeTodo({ repeat: 7 }));

    expect(saved.completed).not.toBeNull();
    expect(mockedCreateTodo).toHaveBeenCalledTimes(1);
  });

  it('uncompletes without creating a repeat successor', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useToggleCompletionMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const saved = await result.current.mutateAsync(
      makeTodo({ repeat: 7, completed: '2026-01-05T10:00:00.000Z' }),
    );

    expect(saved.completed).toBeNull();
    expect(mockedCreateTodo).not.toHaveBeenCalled();
  });
});

describe('useToggleTimeTrackingMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('starts tracking when no entry is running', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useToggleTimeTrackingMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const todo = makeTodo();
    const saved = await result.current.mutateAsync(todo);

    expect(Object.values(saved.active)).toEqual([null]);
    expect(mockedUpdateTodo).toHaveBeenCalled();
  });

  it('stops the running entry', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useToggleTimeTrackingMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const runningAt = '2026-01-05T09:00:00.000Z';
    const saved = await result.current.mutateAsync(makeTodo({ active: { [runningAt]: null } }));

    expect(saved.active[runningAt]).not.toBeNull();
  });
});
