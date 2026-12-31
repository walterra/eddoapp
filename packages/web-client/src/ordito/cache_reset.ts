/**
 * Full reset of the client-side ordito caches.
 *
 * Replaces the per-user QueryClient recreation: EddoContent calls this when
 * the authenticated username changes so the next user starts with an empty
 * resource cache, no inflight fetch tracking, and empty audit buckets.
 */

import { clearResourceCache } from '@orditojs/core';

import { resetAuditStreamStore } from './audit_stream_store';
import { resetFetchTracker } from './fetch_tracker';

/** Clears the resource cache, fetch tracker, and audit stream store. */
export function resetOrditoCaches(): void {
  clearResourceCache();
  resetFetchTracker();
  resetAuditStreamStore();
}
