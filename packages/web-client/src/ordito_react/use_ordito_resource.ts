/**
 * React hook consuming an ordito resource.
 *
 * ordito's Resource exposes tracked and untracked reads but no subscribe
 * surface (see walterra/ordito#113), so the hook bridges the state signal
 * through a scoped effect (effect_bridge.ts) into
 * useSyncExternalStore. Snapshots come from the untracked `peek()` read:
 * the kernel commits a fresh state object per write, so peek identity is
 * stable between changes and satisfies useSyncExternalStore's snapshot
 * contract.
 */

import { type Resource, type ResourceState, type ResourceStatus } from '@orditojs/core';
import { useCallback, useSyncExternalStore } from 'react';

import { subscribeViaEffect } from './effect_bridge';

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
 * render re-subscribes every render. Subscribe triggers the resource's
 * tracked read, which starts the fetch when pending; renders themselves
 * never fetch because snapshots read `peek()`.
 *
 * @param source The resource to observe.
 * @returns Current { data, status, error }; re-renders on state changes.
 */
export function useOrditoResource<T>(source: Resource<T>): OrditoResourceResult<T> {
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeViaEffect(source, onStoreChange),
    [source],
  );
  const getSnapshot = useCallback(() => source.peek(), [source]);
  const state: ResourceState<T> = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return state;
}
