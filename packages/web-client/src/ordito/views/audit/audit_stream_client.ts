/**
 * Kernel SSE client for the audit log stream.
 *
 * Connects to /api/audit-log/stream, batches received entries (100 ms
 * debounce, matching the React hook) and merges them into the audit stream
 * store. The React hook (hooks/use_audit_log_stream.ts) mirrors the same
 * store; only one client should run per session.
 */

import { signal, type Signal } from '@orditojs/core';

import type { AuditEntry } from '../../audit_stream_store';
import { addAuditEntries } from '../../audit_stream_store';

/** Debounce delay for batching SSE updates (ms). */
const SSE_UPDATE_DEBOUNCE_MS = 100;

/** The running stream client. */
export interface AuditStreamClient {
  /** True while the EventSource reports an open connection. */
  readonly connected: Signal<boolean>;
  /** Closes the connection and flushes buffered entries. */
  stop(): void;
}

/** Parameters of the stream client factory. */
export interface AuditStreamClientParams {
  readonly token: string;
  readonly maxEntriesPerSource: number;
}

/** Builds the audit SSE url carrying the auth token. */
export function buildAuditStreamUrl(token: string): string {
  return `/api/audit-log/stream?token=${encodeURIComponent(token)}`;
}

/** Mutable buffer shared by the entry handler and the flush timer. */
interface PendingBuffer {
  entries: AuditEntry[];
  timer: ReturnType<typeof setTimeout> | null;
}

/** Flushes buffered entries into the store in one batch. */
function flush(buffer: PendingBuffer, maxEntriesPerSource: number): void {
  if (buffer.timer !== null) {
    clearTimeout(buffer.timer);
    buffer.timer = null;
  }
  if (buffer.entries.length === 0) return;
  addAuditEntries([...buffer.entries], maxEntriesPerSource);
  buffer.entries = [];
}

/**
 * Opens the audit stream connection.
 *
 * @param params auth token and per-source entry cap
 * @return the client with a connected signal and stop()
 */
export function createAuditStreamClient(params: AuditStreamClientParams): AuditStreamClient {
  const connected = signal<boolean>(false);
  const buffer: PendingBuffer = { entries: [], timer: null };

  const eventSource = new EventSource(buildAuditStreamUrl(params.token));
  eventSource.addEventListener('connected', () => connected.set(true));
  eventSource.onopen = (): void => connected.set(true);
  eventSource.onerror = (): void => connected.set(false);
  eventSource.addEventListener('audit-entry', (event: MessageEvent) => {
    try {
      buffer.entries.push(JSON.parse(event.data as string) as AuditEntry);
    } catch (error) {
      console.error('[AuditStream] Failed to parse entry:', error);
      return;
    }
    if (buffer.timer !== null) clearTimeout(buffer.timer);
    buffer.timer = setTimeout(
      () => flush(buffer, params.maxEntriesPerSource),
      SSE_UPDATE_DEBOUNCE_MS,
    );
  });

  return {
    connected,
    stop: (): void => {
      eventSource.close();
      flush(buffer, params.maxEntriesPerSource);
      connected.set(false);
    },
  };
}
