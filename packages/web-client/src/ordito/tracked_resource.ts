/**
 * Resource factory that records inflight state in the fetch tracker.
 *
 * Wraps ordito's resource() so every fetch begin/end lands in
 * fetch_tracker.ts, giving React consumers an isFetching view that
 * ResourceState does not expose (see fetch_tracker.ts).
 *
 * The swr window defaults to ordito's own default (0): the settle-triggered
 * background refetch race is fixed upstream (walterra/ordito#123), so a
 * read that wakes on a fetch's own settle commit does not refetch. Keys
 * that accept client-side writes outside transactions (updateResource,
 * streams) can still pin a nonzero swr window via options.
 */

import { resource, type Resource, type ResourceOptions } from '@orditojs/core';

import { beginFetch, endFetch } from './fetch_tracker';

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
  return resource<T>(async (signal) => {
    beginFetch(key);
    try {
      return await fetcher(signal);
    } finally {
      endFetch(key);
    }
  }, options);
}
