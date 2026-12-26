import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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

vi.mock('./use_auth', () => ({
  useAuth: () => ({ isAuthenticated: isAuthenticatedMock.current, logout: logoutMock }),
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
let capturedQueryClient: QueryClient;
let invalidateQueriesSpy: ReturnType<typeof vi.spyOn>;

const createWrapper = () => {
  const Wrapper = ({ children }: { children: ReactNode }) => {
    capturedQueryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    invalidateQueriesSpy = vi.spyOn(capturedQueryClient, 'invalidateQueries');
    return (
      <QueryClientProvider client={capturedQueryClient}>
        <DatabaseChangesProvider>{children}</DatabaseChangesProvider>
      </QueryClientProvider>
    );
  };
  Wrapper.displayName = 'DatabaseChangesTestWrapper';
  return Wrapper;
};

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
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: createWrapper() });

    expect(result.current.isListening).toBe(true);
    expect(openChangesStreamMock).toHaveBeenCalledOnce();
    expect(result.current.changeCount).toBe(0);
  });

  it('does not open the stream when unauthenticated', () => {
    isAuthenticatedMock.current = false;
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: createWrapper() });

    expect(openChangesStreamMock).not.toHaveBeenCalled();
    expect(result.current.isListening).toBe(false);
  });

  it('invalidates todo and activity queries after the debounce window', () => {
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: createWrapper() });
    const stream = capturedStreams[0]!;

    emitChange(stream, 'todo-1');
    emitChange(stream, 'todo-2');
    expect(invalidateQueriesSpy).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: ['todos'] });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: ['activities'] });
    expect(result.current.changeCount).toBe(2);
  });

  it('skips invalidation for recently mutated documents', () => {
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: createWrapper() });
    const stream = capturedStreams[0]!;

    recentMutations.add('local-todo');
    emitChange(stream, 'local-todo');
    act(() => {
      vi.advanceTimersByTime(150);
    });

    expect(invalidateQueriesSpy).not.toHaveBeenCalled();
    expect(recentMutations.has('local-todo')).toBe(false);
    expect(result.current.changeCount).toBe(0);
    recentMutations.clear();
  });

  it('flushes pending changes and closes the stream on unmount', async () => {
    const { unmount } = renderHook(() => useDatabaseChanges(), {
      wrapper: createWrapper(),
    });
    const stream = capturedStreams[0]!;

    emitChange(stream, 'todo-1');
    unmount();

    expect(stream.close).toHaveBeenCalledOnce();
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: ['todos'] });
    expect(invalidateQueriesSpy).toHaveBeenCalledWith({ queryKey: ['activities'] });
  });

  it('keeps listening when the stream reports an error', () => {
    const { result } = renderHook(() => useDatabaseChanges(), { wrapper: createWrapper() });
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
    renderHook(() => useDatabaseChanges(), { wrapper: createWrapper() });
    const stream = capturedStreams[0]!;

    act(() => {
      stream.handlers.onError?.();
    });

    expect(logoutMock).toHaveBeenCalledOnce();
  });

  it('does not log out on stream error while the stored token is valid', () => {
    const validToken = `header.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))}.sig`;
    localStorage.setItem('authToken', JSON.stringify({ token: validToken }));
    renderHook(() => useDatabaseChanges(), { wrapper: createWrapper() });
    const stream = capturedStreams[0]!;

    act(() => {
      stream.handlers.onError?.();
    });

    expect(logoutMock).not.toHaveBeenCalled();
  });
});
