/**
 * Resource factory that records inflight state in the fetch tracker.
 *
 * Wraps ordito's resource() so every fetch begin/end lands in
 * fetch_tracker.ts, giving React consumers an isFetching view that
 * ResourceState does not expose (see fetch_tracker.ts).
 */

import { resource, type Resource, type ResourceOptions } from '@orditojs/core';

import { beginFetch, endFetch } from './fetch_tracker';

/**
 * Default swr window (ms) for client-facing resources.
 *
 * A zero window makes settled data stale on the very next tracked read, so
 * every settle would fire a background refetch that can clobber optimistic
 * writes (see ordito_react README). 30s keeps reads quiet between invalidations.
 */
export const REVALIDATION_WINDOW_MS = 30_000;

/**
 * Creates a keyed resource whose fetches are tracked for isFetching reads.
 *
 * @param fetcher async data source, receives an abort signal
 * @param options resource options; the key is used as the tracker identity
 * @return the tracked resource
 */
export function trackedResource<T>(
  fetcher: (signal: AbortSignal) => Promise<T> | T,
  options: ResourceOptions<T> = {},
): Resource<T> {
  const key = options.key ?? '';
  return resource<T>(
    async (signal) => {
      beginFetch(key);
      try {
        return await fetcher(signal);
      } finally {
        endFetch(key);
      }
    },
    { swr: REVALIDATION_WINDOW_MS, ...options },
  );
}
