/**
 * React-view adapter for ordito resources.
 *
 * Reshapes a resource's ResourceState into the query-result view the React
 * components consume (data/isLoading/isFetching/isFetched/error/refetch)
 * without react-query. The isFetching flag comes from the fetch tracker
 * (ordito ResourceState has no fetching flag); every other flag derives
 * from the resource status. Subscriptions are direct: Resource and the
 * tracker's kernel signal both implement Versioned.
 */

import { type Resource, type ResourceState, type ResourceStatus } from '@orditojs/core';
import { useCallback, useSyncExternalStore } from 'react';

import { fetchTrackerVersion, isKeyFetching } from '../ordito/fetch_tracker';
import { normalizeError } from './error_normalizer';

/** Query-result-shaped view of an ordito resource. */
export interface ResourceResult<T> {
  /** Last good data; undefined before the first settle (SWR keeps it). */
  data: T | undefined;
  /** Resource lifecycle status, or 'disabled' while the hook is off. */
  status: ResourceStatus | 'disabled';
  /** Last error; null when not errored. */
  error: Error | null;
  /** True while the first load has not settled. */
  isLoading: boolean;
  /** True while a fetch (initial or background) is inflight. */
  isFetching: boolean;
  /** True once a successful fetch has settled at least once. */
  isFetched: boolean;
  /** True when the last settle succeeded. */
  isSuccess: boolean;
  /** True when the last settle errored. */
  isError: boolean;
  /** Forces a revalidation; resolves with the settled state, never rejects. */
  refetch: () => Promise<ResourceState<T>>;
}

const DISPOSED: () => void = () => undefined;

/**
 * Subscribes a component to an ordito resource and reshapes the state.
 *
 * @param source referentially stable resource (useMemo or module constant)
 * @param enabled when false, skips the subscription and reports idle state
 * @return the query-result-shaped resource view
 */
export function useResourceResult<T>(source: Resource<T>, enabled = true): ResourceResult<T> {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!enabled) return DISPOSED;
      source(); // Kick: starts the initial fetch when the entry is pending.
      const unsubscribeSource = source.subscribe(onStoreChange);
      const unsubscribeTracker = fetchTrackerVersion.subscribe(onStoreChange);
      return () => {
        unsubscribeSource();
        unsubscribeTracker();
      };
    },
    [source, enabled],
  );
  const getSnapshot = useCallback(() => source.peek(), [source]);
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const fetchVersion = useSyncExternalStore(
    useCallback((onStoreChange: () => void) => fetchTrackerVersion.subscribe(onStoreChange), []),
    () => fetchTrackerVersion.peek(),
    () => fetchTrackerVersion.peek(),
  );

  if (!enabled) {
    return {
      data: undefined,
      status: 'disabled',
      error: null,
      isLoading: false,
      isFetching: false,
      isFetched: false,
      isSuccess: false,
      isError: false,
      refetch: async () => state,
    };
  }

  // Reading the version keeps the subscription meaningful; the actual
  // per-key check happens through the tracker's map.
  void fetchVersion;

  return {
    data: state.data,
    status: state.status,
    error: normalizeError(state.error),
    isLoading: state.status === 'pending',
    isFetching: isKeyFetching(source.key),
    isFetched: state.updatedAt > 0,
    isSuccess: state.status === 'fresh',
    isError: state.status === 'errored',
    refetch: () => source.refresh(),
  };
}
