/**
 * React hook consuming an ordito resource.
 *
 * ordito 0.11.0 made Resource extend Versioned (walterra/ordito#113):
 * the kernel's subscription surface is passed through from the resource's
 * internal state signal. The hook therefore subscribes directly —
 * useSyncExternalStore(res.subscribe, res.peek) — with no effect bridge.
 * The subscribe callback performs one untracked tracked-read kick before
 * subscribing, which starts the initial fetch exactly when the pending
 * state has no inflight fetch (renders never fetch: snapshots read
 * peek()).
 */

import { type Resource, type ResourceState, type ResourceStatus } from '@orditojs/core';
import { useCallback, useSyncExternalStore } from 'react';

/** Snapshot view of a resource's state. */
export interface OrditoResourceResult<T> {
  /** Last good data; kept across errors (SWR). Undefined before first settle. */
  data: T | undefined;
  /** Lifecycle of the cached data. */
  status: ResourceStatus;
  /** Last error; undefined when not errored. */
  error: unknown;
}

/**
 * Subscribes a React component to an ordito resource's state.
 *
 * The resource must be referentially stable across renders (module-level
 * constant or useMemo keyed on stable inputs) — a new Resource object per
 * render re-subscribes every render. Subscribing triggers one tracked read
 * that starts the fetch when pending; renders themselves never fetch
 * because snapshots read `peek()`.
 *
 * @param source The resource to observe.
 * @returns Current { data, status, error }; re-renders on state changes.
 */
export function useOrditoResource<T>(source: Resource<T>): OrditoResourceResult<T> {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      source(); // Kick: starts the initial fetch when the entry is pending.
      return source.subscribe(onStoreChange);
    },
    [source],
  );
  const getSnapshot = useCallback(() => source.peek(), [source]);
  const state: ResourceState<T> = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return state;
}
