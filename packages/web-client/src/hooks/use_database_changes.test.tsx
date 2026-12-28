import { resource, resourceKey } from '@orditojs/core';
import { act, renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChangeEvent, ChangesStream, ChangesStreamHandlers } from '../api/changes_stream';

import { recentMutations } from './use_recent_mutations';

const { openChangesStreamMock, isAuthenticatedMock, logoutMock } = vi.hoisted(() => ({
  openChangesStreamMock: vi.fn(),
  isAuthenticatedMock: { current: true },
  logoutMock: vi.fn(),
}));

vi.mock('../api/changes_stream', () => ({
  openChangesStream: openChangesStreamMock,
}));

vi.mock('../ordito/views/auth/use_auth_state', () => ({
  useAuthState: () => ({ isAuthenticated: isAuthenticatedMock.current, logout: logoutMock }),
}));

import { DatabaseChangesProvider, useDatabaseChanges } from './use_database_changes';

const createChangeEvent = (id: string): ChangeEvent => ({
  changes: [{ rev: '1-abc' }],
  id,
});

interface StreamHarness {
  close: ReturnType<typeof vi.fn>;
  handlers: ChangesStreamHandlers;
}

const capturedStreams: StreamHarness[] = [];

const Wrapper = ({ children }: { children: ReactNode }) => (
  <DatabaseChangesProvider>{children}</DatabaseChangesProvider>
);

/** Seeds a settled ["todos"] resource whose fetcher counts invalidations. */
async function seedTodosResource(fetcher: () => Promise<string[]>) {
  const key = resourceKey('todos', 'byDueDate', 'provider', 'test');
  const source = resource(fetcher, { key });
  await source.refresh();
  return fetcher;
}

const emitChange = (stream: StreamHarness, id: string): void => {
  act(() => {
    stream.handlers.onChange(createChangeEvent(id));
  });
};

describe('DatabaseChangesProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    capturedStreams.length = 0;
    isAuthenticatedMock.current = true;
    openChangesStreamMock.mockImplementation((handlers: ChangesStreamHandlers): ChangesStream => {
      const close = vi.fn();
      capturedStreams.push({ close, handlers });
      return { close };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('throws when useDatabaseChanges is used outside the provider', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useDatabaseChanges())).toThrow(
      'useDatabaseChanges must be used within a DatabaseChangesProvider',
    );
    errorSpy.mockRestore();
  });

  it('opens the changes stream when authenticated', () => {
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: Wrapper });

    expect(result.current.isListening).toBe(true);
    expect(openChangesStreamMock).toHaveBeenCalledOnce();
    expect(result.current.changeCount).toBe(0);
  });

  it('does not open the stream when unauthenticated', () => {
    isAuthenticatedMock.current = false;
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: Wrapper });

    expect(openChangesStreamMock).not.toHaveBeenCalled();
    expect(result.current.isListening).toBe(false);
  });

  it('invalidates todo resources after the debounce window', async () => {
    const fetcher = vi.fn(async () => ['todo-1']);
    await seedTodosResource(fetcher);
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: Wrapper });
    const stream = capturedStreams[0]!;

    emitChange(stream, 'todo-1');
    emitChange(stream, 'todo-2');

    act(() => {
      vi.advanceTimersByTime(150);
    });

    // One invalidation cycle revalidated the settled todos resource
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.current.changeCount).toBe(2);
  });

  it('skips invalidation for recently mutated documents', async () => {
    const fetcher = vi.fn(async () => ['todo-1']);
    await seedTodosResource(fetcher);
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: Wrapper });
    const stream = capturedStreams[0]!;

    recentMutations.add('local-todo');
    emitChange(stream, 'local-todo');
    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(recentMutations.has('local-todo')).toBe(false);
    expect(result.current.changeCount).toBe(0);
    recentMutations.clear();
  });

  it('flushes pending changes and closes the stream on unmount', async () => {
    const fetcher = vi.fn(async () => ['todo-1']);
    await seedTodosResource(fetcher);
    const { unmount } = renderHook(() => useDatabaseChanges(), { wrapper: Wrapper });
    const stream = capturedStreams[0]!;

    emitChange(stream, 'todo-1');
    unmount();

    expect(stream.close).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps listening when the stream reports an error', () => {
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: Wrapper });
    const stream = capturedStreams[0]!;

    act(() => {
      stream.handlers.onError?.();
    });

    expect(result.current.isListening).toBe(true);
    expect(stream.close).not.toHaveBeenCalled();
  });

  it('logs out when the stream reports an error and the stored token is expired', () => {
    const expiredToken = `header.${btoa(JSON.stringify({ exp: 1 }))}.sig`;
    localStorage.setItem('authToken', JSON.stringify({ token: expiredToken }));
    renderHook(() => useDatabaseChanges(), { wrapper: Wrapper });
    const stream = capturedStreams[0]!;

    act(() => {
      stream.handlers.onError?.();
    });

    expect(logoutMock).toHaveBeenCalledOnce();
  });

  it('does not log out on stream error while the stored token is valid', () => {
    const validToken = `header.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;
    localStorage.setItem('authToken', JSON.stringify({ token: validToken }));
    renderHook(() => useDatabaseChanges(), { wrapper: Wrapper });
    const stream = capturedStreams[0]!;

    act(() => {
      stream.handlers.onError?.();
    });

    expect(logoutMock).not.toHaveBeenCalled();
  });
});
