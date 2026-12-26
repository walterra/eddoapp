/**
 * Tests for audited todo mutation hooks.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { createTodo, deleteTodo, updateTodo } from '../api/http';
import { useAuditLog } from './use_audit_log';
import {
  useAuditedCreateTodoMutation,
  useAuditedDeleteTodoMutation,
  useAuditedSaveTodoMutation,
  useAuditedTodoMutation,
  useAuditedToggleCompletionMutation,
  useAuditedToggleTimeTrackingMutation,
} from './use_audited_todo_mutations';
import { recentMutations } from './use_recent_mutations';

vi.mock('../api/http', () => ({
  updateTodo: vi.fn(),
  createTodo: vi.fn(),
  deleteTodo: vi.fn(),
}));

vi.mock('../telemetry', () => ({
  withSpan: (_name: string, _attributes: object, fn: () => unknown) => fn(),
}));

const logAudit = vi.fn();

vi.mock('./use_audit_log', () => ({
  useAuditLog: () => ({ logAudit }),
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

/** Flushes pending onSuccess promises. */
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('useAuditedTodoMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('persists updates and logs a completion audit action', async () => {
    const completedAt = '2026-01-05T10:00:00.000Z';
    const saved = makeTodo({ completed: completedAt });
    mockedUpdateTodo.mockResolvedValue(saved);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAuditedTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    await result.current.mutateAsync({ todo: saved, originalTodo: makeTodo() });
    await flush();

    expect(mockedUpdateTodo).toHaveBeenCalledWith('todo-1', saved);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'complete', entityId: 'todo-1' }),
    );
  });
});

describe('useAuditedCreateTodoMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('creates through the API and logs a create action', async () => {
    const saved = makeTodo();
    mockedCreateTodo.mockResolvedValue(saved);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAuditedCreateTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    await result.current.mutateAsync(saved);
    await flush();

    expect(mockedCreateTodo).toHaveBeenCalledWith(saved);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'create', entityId: 'todo-1' }),
    );
  });
});

describe('useAuditedDeleteTodoMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('deletes through the API and logs a delete action', async () => {
    mockedDeleteTodo.mockResolvedValue(undefined);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAuditedDeleteTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const deleted = await result.current.mutateAsync(makeTodo());
    await flush();

    expect(mockedDeleteTodo).toHaveBeenCalledWith('todo-1');
    expect(deleted._id).toBe('todo-1');
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'delete', entityId: 'todo-1' }),
    );
  });
});

describe('useAuditedSaveTodoMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('creates the repeat successor when a repeating todo completes', async () => {
    const completedAt = '2026-01-05T10:00:00.000Z';
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    mockedCreateTodo.mockResolvedValue(makeTodo());
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAuditedSaveTodoMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const completedTodo = makeTodo({ completed: completedAt, repeat: 7 });
    await result.current.mutateAsync({ todo: completedTodo, originalTodo: makeTodo() });
    await flush();

    expect(mockedUpdateTodo).toHaveBeenCalledWith('todo-1', completedTodo);
    expect(mockedCreateTodo).toHaveBeenCalledTimes(1);
    expect(mockedCreateTodo.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        repeat: 7,
        completed: null,
        active: {},
        title: completedTodo.title,
      }),
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'complete', entityId: 'todo-1' }),
    );
  });
});

describe('useAuditedToggleCompletionMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('toggles completion through the audited update mutation', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAuditedToggleCompletionMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const saved = await result.current.mutateAsync(makeTodo());
    await flush();

    expect(saved.completed).not.toBeNull();
    expect(mockedUpdateTodo).toHaveBeenCalled();
    expect(mockedCreateTodo).not.toHaveBeenCalled();
  });
});

describe('useAuditedToggleTimeTrackingMutation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recentMutations.clear();
  });

  it('starts tracking and logs time_tracking_start', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAuditedToggleTimeTrackingMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const saved = await result.current.mutateAsync(makeTodo());
    await flush();

    expect(Object.values(saved.active)).toEqual([null]);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'time_tracking_start', entityId: 'todo-1' }),
    );
  });

  it('stops tracking and logs time_tracking_stop', async () => {
    mockedUpdateTodo.mockImplementation(async (_id, todo) => todo);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAuditedToggleTimeTrackingMutation(), {
      wrapper: createWrapper(queryClient),
    });

    const runningAt = '2026-01-05T09:00:00.000Z';
    await result.current.mutateAsync(makeTodo({ active: { [runningAt]: null } }));
    await flush();

    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'time_tracking_stop', entityId: 'todo-1' }),
    );
  });
});

describe('useAuditLog usage', () => {
  it('exposes the mocked hook used by audited mutations', () => {
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAuditLog(), {
      wrapper: createWrapper(queryClient),
    });
    expect(result.current.logAudit).toBe(logAudit);
    void waitFor;
  });
});
