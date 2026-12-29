/**
 * Resource factory that records inflight state in the fetch tracker.
 *
 * Wraps ordito's resource() so every fetch begin/end lands in
 * fetch_tracker.ts, giving React consumers an isFetching view that
 * ResourceState does not expose (see fetch_tracker.ts).
 *
 * ## Default swr window
 *
 * Tracked resources default to a 30s swr window unless the caller pins one.
 * With ordito's default window of 0, EVERY tracked read of settled data is
 * expired and fires a background refetch: one settle wakes the dependent
 * effects, which read again, which refetches, which settles and wakes them
 * again. Navigating weeks accumulated dozens of such loops and saturated the
 * browser's per-host socket pool. A nonzero window throttles that churn to
 * at most one background revalidation per window per key; server-driven
 * changes still revalidate immediately through the changes bridge's
 * invalidation, which skips keys with an inflight fetch.
 *
 * Keys that accept client-side writes outside transactions (updateResource,
 * streams) should pin their own nonzero window via options; the docs on
 * ResourceOptions.swr describe the last-writer race for those.
 */

import { resource, type Resource, type ResourceOptions } from '@orditojs/core';

import { beginFetch, endFetch } from './fetch_tracker';

/** Default swr window for tracked resources (ms). */
export const DEFAULT_SWR_MS = 30_000;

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
  const { swr = DEFAULT_SWR_MS, ...rest } = options;
  return resource<T>(
    async (signal) => {
      beginFetch(key);
      try {
        return await fetcher(signal);
      } finally {
        endFetch(key);
      }
    },
    { ...rest, swr },
  );
}
