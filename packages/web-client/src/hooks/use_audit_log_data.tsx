/**
 * Hook for fetching and managing audit log entries.
 * Combines initial fetch (ordito auditBySourceResource) with real-time SSE
 * updates from the audit stream store, bucketed by source.
 */

import { useEffect, useMemo } from 'react';

import type { AuditSource } from '@eddo/core-shared';

import { auditBySourceResource, type AuditLogBySourceResponse } from '../ordito/audit_resources';
import {
  auditBucketsSignal,
  createEmptyBuckets,
  mergeInitialAuditBuckets,
  type AuditEntriesBySource,
} from '../ordito/audit_stream_store';
import { useAuthState } from '../ordito/views/auth/use_auth_state';
import { useOrditoSignal } from '../ordito_react';
import { aggregateEntries, filterEntriesBySource, useAuditLogStream } from './use_audit_log_stream';
import { useResourceResult } from './use_resource_result';

interface UseAuditLogOptions {
  /** Enable/disable fetching and streaming. Defaults to true. */
  enabled?: boolean;
  /** Number of entries per source to fetch initially */
  limitPerSource?: number;
}

/** Get error message from error object */
function getErrorMessage(error: unknown): string | null {
  return error instanceof Error ? error.message : null;
}

/** Determines whether any bucket holds entries. */
function hasBucketsEntries(buckets: AuditEntriesBySource): boolean {
  return Object.values(buckets).some((entries) => entries.length > 0);
}

/**
 * Fetches initial audit log entries (bucketed by source) and subscribes to
 * real-time updates.
 */
export function useAuditLog(options: UseAuditLogOptions = {}) {
  const { enabled = true, limitPerSource = 20 } = options;
  const { authToken, isAuthenticated } = useAuthState();
  const queryEnabled = enabled && isAuthenticated && !!authToken?.token;

  // Fetch initial data bucketed by source
  const source = useMemo(() => auditBySourceResource(limitPerSource), [limitPerSource]);
  const result = useResourceResult<AuditLogBySourceResponse>(source, queryEnabled);

  // Sync initial data into the stream store (merges with SSE entries)
  useEffect(() => {
    if (result.data?.entriesBySource) {
      mergeInitialAuditBuckets(result.data.entriesBySource, limitPerSource);
    }
  }, [result.data, limitPerSource]);

  // Connect to SSE stream
  const streamState = useAuditLogStream({
    enabled: queryEnabled,
    maxEntriesPerSource: limitPerSource,
  });

  // Reactively read the merged stream store
  const streamBuckets = useOrditoSignal(auditBucketsSignal());
  const entriesBySource = hasBucketsEntries(streamBuckets)
    ? streamBuckets
    : (result.data?.entriesBySource ?? createEmptyBuckets());

  // Compute flat entries list (for backward compatibility or "all" filter)
  const entries = useMemo(() => aggregateEntries(entriesBySource), [entriesBySource]);

  return {
    /** Entries grouped by source */
    entriesBySource,
    /** All entries aggregated and sorted (newest first) */
    entries,
    /** Loading state */
    isLoading: result.isLoading,
    /** Error message if fetch failed */
    error: getErrorMessage(result.error),
    /** SSE connection status */
    isConnected: streamState.isConnected,
    /** SSE connection error */
    connectionError: streamState.error,
    /** Trigger a refresh of initial data */
    refresh: () => void result.refetch(),
    /** Reconnect SSE stream */
    reconnect: streamState.reconnect,
    /** Helper to filter entries by source with limit */
    getFilteredEntries: (source: AuditSource | 'all', limit = 20) =>
      filterEntriesBySource(entriesBySource, source, limit),
  };
}
