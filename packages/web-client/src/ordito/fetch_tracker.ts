/**
 * Inflight-fetch tracking for ordito resources.
 *
 * ordito's ResourceState has no "fetching" flag (a background revalidation
 * keeps the last data and does not change status), so React consumers that
 * need an isFetching signal (dimming during refetch) track inflight fetches
 * here: every tracked resource wraps its fetcher with begin/end and bumps a
 * kernel signal, which the React side mirrors through useOrditoSignal.
 */

import { signal } from '@orditojs/core';

/** Keys with at least one inflight fetch, with their inflight count. */
const inflightCounts = new Map<string, number>();

/** Kernel signal bumped on every inflight-count change. */
export const fetchTrackerVersion = signal(0);

/**
 * Records the start of a fetch for `key`.
 *
 * @param key serialized resource key of the fetching resource
 */
export function beginFetch(key: string): void {
  inflightCounts.set(key, (inflightCounts.get(key) ?? 0) + 1);
  fetchTrackerVersion.set(fetchTrackerVersion.peek() + 1);
}

/**
 * Records the end of a fetch for `key` (success, error, or abort).
 *
 * @param key serialized resource key of the fetching resource
 */
export function endFetch(key: string): void {
  const remaining = (inflightCounts.get(key) ?? 1) - 1;
  if (remaining > 0) inflightCounts.set(key, remaining);
  else inflightCounts.delete(key);
  fetchTrackerVersion.set(fetchTrackerVersion.peek() + 1);
}

/**
 * Reports whether a fetch is inflight for `key`.
 *
 * @param key serialized resource key
 * @return true while at least one fetch for the key is inflight
 */
export function isKeyFetching(key: string): boolean {
  return inflightCounts.has(key);
}

/** Clears all inflight tracking state (tests, cache resets). */
export function resetFetchTracker(): void {
  inflightCounts.clear();
  fetchTrackerVersion.set(fetchTrackerVersion.peek() + 1);
}
