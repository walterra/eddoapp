/**
 * Tests for @orditojs/react-adapter's useOrditoResource, exercised through
 * eddo's usage.
 *
 * Deltas versus the deleted local hook: the package hook never fetches on
 * subscribe (the local hook kicked a tracked read there), so these tests
 * trigger loads explicitly via refresh(). The result surface additionally
 * exposes isFetching and refresh().
 *
 * All resources use a nonzero swr window: the swr: 0 default fires a
 * background refetch on every tracked read, which races and overwrites
 * test writes (ordito's documented last-writer semantics). See the
 * module README for the recommendation this reflects.
 */

import {
  clearResourceCache,
  invalidateResource,
  resource,
  resourceKey,
  updateResource,
  type Resource,
} from '@orditojs/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useOrditoResource } from '@orditojs/react-adapter';

/** Test window long enough that no background revalidation interferes. */
const SWR_WINDOW_MS = 60_000;

/** Resets the shared resource registry between tests. */
afterEach(() => {
  clearResourceCache();
});

/** Builds a test resource with the stable swr window. */
function testResource<T>(fetcher: (call: number) => Promise<T>, key: string): Resource<T> {
  let calls = 0;
  const counted = async () => {
    calls += 1;
    return fetcher(calls);
  };
  return resource(counted, { key, swr: SWR_WINDOW_MS });
}

describe('useOrditoResource', () => {
  it('reports pending before the fetch settles, then fresh data', async () => {
    const source = testResource(async () => ['todo-a', 'todo-b'], 'todos:test');

    const { result } = renderHook(() => useOrditoResource(source));

    expect(result.current.status).toBe('pending');
    expect(result.current.data).toBeUndefined();
    expect(result.current.isFetching).toBe(true);

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.status).toBe('fresh');
    expect(result.current.data).toEqual(['todo-a', 'todo-b']);
    expect(result.current.error).toBeUndefined();
    expect(result.current.isFetching).toBe(false);
  });

  it('reports errored status with the fetch error', async () => {
    const failure = new Error('boom');
    const source = testResource(async () => {
      throw failure;
    }, 'todos:errored');

    const { result } = renderHook(() => useOrditoResource(source));

    await act(async () => {
      await result.current.refresh();
    });

    expect(result.current.status).toBe('errored');
    expect(result.current.error).toBe(failure);
    expect(result.current.data).toBeUndefined();
  });

  it('re-renders through invalidation and background revalidation', async () => {
    const source = testResource(async (call) => [`fetch-${call}`], 'todos:invalidated');

    const { result } = renderHook(() => useOrditoResource(source));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(['fetch-1']);

    act(() => {
      invalidateResource('todos:invalidated');
    });

    await waitFor(() => expect(result.current.data).toEqual(['fetch-2']));
    expect(result.current.status).toBe('fresh');
  });

  it('re-renders with new data written through the cache', async () => {
    const key = resourceKey('todos', 'written');
    const source = testResource(async () => ['original'], key);

    const { result } = renderHook(() => useOrditoResource(source));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(['original']);

    act(() => {
      updateResource<string[]>(key, (previous) => [...(previous ?? []), 'added']);
    });

    await waitFor(() => expect(result.current.data).toEqual(['original', 'added']));
  });

  it('stops observing after unmount', async () => {
    const key = resourceKey('todos', 'unmounted');
    const fetcher = vi.fn(async () => ['data']);
    const source = resource(fetcher, { key, swr: SWR_WINDOW_MS });

    const { result, unmount } = renderHook(() => useOrditoResource(source));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(['data']);

    unmount();
    act(() => {
      updateResource(key, () => ['after-unmount']);
    });
    expect(result.current.data).toEqual(['data']);

    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('subscribes and unsubscribes directly through the Versioned surface', () => {
    const source = testResource(async () => ['data'], 'todos:versioned-surface');
    const unsubscribe = vi.fn();
    const subscribeSpy = vi.spyOn(source, 'subscribe').mockImplementation(() => unsubscribe);

    const { unmount } = renderHook(() => useOrditoResource(source));
    expect(subscribeSpy).toHaveBeenCalledTimes(1);

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('re-renders when kernel state commits through res.subscribe', async () => {
    const key = resourceKey('todos', 'subscribe-wake');
    const source = testResource(async () => ['settled'], key);

    const { result } = renderHook(() => useOrditoResource(source));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.status).toBe('fresh');

    // A client-side cache write commits the state signal; the direct
    // Versioned subscription is the only notification path.
    act(() => {
      updateResource<string[]>(key, () => ['written']);
    });

    await waitFor(() => expect(result.current.data).toEqual(['written']));
  });
});
