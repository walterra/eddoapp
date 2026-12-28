/**
 * Hook for real-time audit log updates via Server-Sent Events.
 * Listens to the SSE endpoint and merges entries into the ordito
 * audit-stream store (a kernel signal bucketed by source).
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { AuditSource } from '@eddo/core-shared';
import {
  addAuditEntries,
  auditBucketsSignal,
  createEmptyBuckets,
  type AuditEntriesBySource,
  type AuditEntry,
} from '../ordito/audit_stream_store';
import { useAuthState } from '../ordito/views/auth/use_auth_state';
import { useOrditoSignal } from '../ordito_react';

/** SSE connection state */
export interface AuditStreamState {
  isConnected: boolean;
  lastEventId: string | null;
  error: string | null;
}

const INITIAL_STATE: AuditStreamState = {
  isConnected: false,
  lastEventId: null,
  error: null,
};

/** Default max entries per source bucket */
const DEFAULT_MAX_ENTRIES_PER_SOURCE = 20;

/** Debounce delay for batching SSE updates (ms) */
const SSE_UPDATE_DEBOUNCE_MS = 100;

interface UseAuditLogStreamOptions {
  /** Enable/disable the stream. Defaults to true when authenticated. */
  enabled?: boolean;
  /** Maximum number of entries per source bucket */
  maxEntriesPerSource?: number;
  /** Callback when a new entry is received */
  onEntry?: (entry: AuditEntry) => void;
}

/** Build SSE URL with token */
function buildAuditSSEUrl(token: string): string {
  return `/api/audit-log/stream?token=${encodeURIComponent(token)}`;
}

/** Pending entries buffer for debounced updates */
interface PendingEntriesBuffer {
  entries: AuditEntry[];
  lastEventId: string | null;
  timer: ReturnType<typeof setTimeout> | null;
}

/** Refs used by the SSE stream hook */
interface StreamRefs {
  eventSource: React.MutableRefObject<EventSource | null>;
  pendingBuffer: React.MutableRefObject<PendingEntriesBuffer>;
}

/** Create connected event handler */
function createConnectedHandler(
  setState: React.Dispatch<React.SetStateAction<AuditStreamState>>,
): (event: MessageEvent) => void {
  return (event) => {
    console.log('[AuditStream] Connected:', event.data);
    setState({ isConnected: true, lastEventId: event.lastEventId || null, error: null });
  };
}

/** Options for flushing pending entries */
interface FlushOptions {
  buffer: PendingEntriesBuffer;
  maxEntriesPerSource: number;
  setState: React.Dispatch<React.SetStateAction<AuditStreamState>>;
  onEntry?: (entry: AuditEntry) => void;
}

/** Flush pending entries into the audit stream store */
function flushPendingEntries(options: FlushOptions): void {
  const { buffer, maxEntriesPerSource, setState, onEntry } = options;
  if (buffer.entries.length === 0) return;

  const entriesToFlush = [...buffer.entries];
  const lastEventId = buffer.lastEventId;

  // Clear the buffer
  buffer.entries = [];
  buffer.timer = null;

  // Apply all pending entries in one batch update
  addAuditEntries(entriesToFlush, maxEntriesPerSource);

  setState((prev) => ({ ...prev, lastEventId: lastEventId || prev.lastEventId }));

  // Call onEntry for each entry (if provided)
  if (onEntry) {
    for (const entry of entriesToFlush) {
      onEntry(entry);
    }
  }
}

/** Options for creating entry handler */
interface EntryHandlerOptions {
  maxEntriesPerSource: number;
  setState: React.Dispatch<React.SetStateAction<AuditStreamState>>;
  pendingBuffer: PendingEntriesBuffer;
  onEntry?: (entry: AuditEntry) => void;
}

/** Create debounced audit entry handler that batches updates */
function createEntryHandler(options: EntryHandlerOptions): (event: MessageEvent) => void {
  const { maxEntriesPerSource, setState, pendingBuffer, onEntry } = options;
  return (event) => {
    try {
      const entry = JSON.parse(event.data) as AuditEntry;

      // Add to pending buffer
      pendingBuffer.entries.push(entry);
      pendingBuffer.lastEventId = event.lastEventId || pendingBuffer.lastEventId;

      // Clear existing timer and set new one
      if (pendingBuffer.timer) {
        clearTimeout(pendingBuffer.timer);
      }

      pendingBuffer.timer = setTimeout(() => {
        flushPendingEntries({
          buffer: pendingBuffer,
          maxEntriesPerSource,
          setState,
          onEntry,
        });
      }, SSE_UPDATE_DEBOUNCE_MS);
    } catch (err) {
      console.error('[AuditStream] Failed to parse entry:', err);
    }
  };
}

/** Create error handler */
function createErrorHandler(
  setState: React.Dispatch<React.SetStateAction<AuditStreamState>>,
): () => void {
  return () => {
    console.error('[AuditStream] Connection error');
    setState((prev) => ({ ...prev, isConnected: false, error: 'Connection lost' }));
  };
}

/** Options for cleanup function */
interface CleanupOptions {
  refs: StreamRefs;
  maxEntriesPerSource: number;
  setState: React.Dispatch<React.SetStateAction<AuditStreamState>>;
}

/** Create cleanup function for SSE connection */
function createCleanup(options: CleanupOptions): () => void {
  const { refs, maxEntriesPerSource, setState } = options;
  return () => {
    if (refs.eventSource.current) {
      refs.eventSource.current.close();
      refs.eventSource.current = null;
    }
    if (refs.pendingBuffer.current.timer) {
      clearTimeout(refs.pendingBuffer.current.timer);
      refs.pendingBuffer.current.timer = null;
    }
    if (refs.pendingBuffer.current.entries.length > 0) {
      flushPendingEntries({
        buffer: refs.pendingBuffer.current,
        maxEntriesPerSource,
        setState,
      });
    }
  };
}

/** Options for connect function */
interface ConnectOptions extends CleanupOptions {
  token: string;
  cleanup: () => void;
  onEntry?: (entry: AuditEntry) => void;
}

/** Create connect function for SSE connection */
function createConnect(options: ConnectOptions): () => void {
  const { refs, maxEntriesPerSource, setState, token, cleanup, onEntry } = options;
  return () => {
    cleanup();
    refs.pendingBuffer.current = { entries: [], lastEventId: null, timer: null };
    const eventSource = new EventSource(buildAuditSSEUrl(token));
    refs.eventSource.current = eventSource;
    eventSource.addEventListener('connected', createConnectedHandler(setState));
    eventSource.addEventListener(
      'audit-entry',
      createEntryHandler({
        maxEntriesPerSource,
        setState,
        pendingBuffer: refs.pendingBuffer.current,
        onEntry,
      }),
    );
    eventSource.addEventListener('heartbeat', () => {});
    eventSource.onerror = createErrorHandler(setState);
    eventSource.onopen = () => setState((prev) => ({ ...prev, isConnected: true, error: null }));
  };
}

/**
 * Subscribes to real-time audit log updates via SSE.
 * Merges entries into the audit stream store bucketed by source.
 */
export function useAuditLogStream(options: UseAuditLogStreamOptions = {}) {
  const { enabled = true, maxEntriesPerSource = DEFAULT_MAX_ENTRIES_PER_SOURCE, onEntry } = options;
  const { authToken, isAuthenticated } = useAuthState();
  const [state, setState] = useState<AuditStreamState>(INITIAL_STATE);

  const refs: StreamRefs = {
    eventSource: useRef<EventSource | null>(null),
    pendingBuffer: useRef<PendingEntriesBuffer>({ entries: [], lastEventId: null, timer: null }),
  };

  const cleanupOpts: CleanupOptions = { refs, maxEntriesPerSource, setState };
  const cleanup = useCallback(() => createCleanup(cleanupOpts)(), [maxEntriesPerSource]);

  const connect = useCallback(() => {
    if (!authToken?.token || !enabled) return;
    createConnect({ ...cleanupOpts, token: authToken.token, cleanup, onEntry })();
  }, [authToken?.token, enabled, cleanup, maxEntriesPerSource, onEntry]);

  useEffect(() => {
    if (isAuthenticated && enabled) connect();
    else {
      cleanup();
      setState(INITIAL_STATE);
    }
    return cleanup;
  }, [isAuthenticated, enabled, connect, cleanup]);

  return { ...state, reconnect: connect };
}

/**
 * Hook to get audit log entries bucketed by source from the stream store.
 */
export function useAuditLogEntriesBySource(): AuditEntriesBySource {
  return useOrditoSignal(auditBucketsSignal());
}

/**
 * Helper to aggregate all buckets into a flat sorted array
 * @param buckets - Entries grouped by source
 * @returns All entries sorted by timestamp (newest first)
 */
export function aggregateEntries(buckets: AuditEntriesBySource): AuditEntry[] {
  const allEntries = Object.values(buckets).flat();
  return allEntries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

/**
 * Helper to filter entries by source and limit results
 * @param buckets - Entries grouped by source
 * @param source - Source to filter by, or 'all' for all sources
 * @param limit - Maximum entries to return
 * @returns Filtered and limited entries sorted by timestamp
 */
export function filterEntriesBySource(
  buckets: AuditEntriesBySource,
  source: AuditSource | 'all',
  limit: number = 20,
): AuditEntry[] {
  if (source === 'all') {
    return aggregateEntries(buckets).slice(0, limit);
  }
  return (buckets[source] || []).slice(0, limit);
}

// Types and empty-buckets factory live in the stream store; re-exported here
// for backward compatibility.
export { createEmptyBuckets };
export type { AuditEntriesBySource, AuditEntry, AuditSource };
