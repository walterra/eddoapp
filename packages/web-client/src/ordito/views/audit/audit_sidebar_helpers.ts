/**
 * Pure helpers for the audit sidebar (ported from components/audit_sidebar_helpers.ts).
 */

import type { AuditLogAlpha1, AuditSource } from '@eddo/core-shared';

import { auditBucketsSignal, type AuditEntriesBySource } from '../../audit_stream_store';

/** Collects entity ids deleted by the given entries. */
export function getDeletedEntityIds(entries: readonly AuditLogAlpha1[]): Set<string> {
  return new Set(
    entries.filter((entry) => entry.action === 'delete').map((entry) => entry.entityId),
  );
}

/** Formats a timestamp as a relative time ("2 min ago", "3d ago"). */
export function formatRelativeTime(timestamp: string): string {
  const diffMs = Date.now() - new Date(timestamp).getTime();
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/** Extracts a display title from an audit entry (after, before, id prefix). */
export function getEntryTitle(entry: AuditLogAlpha1): string {
  const after = entry.after as { title?: string } | undefined;
  const before = entry.before as { title?: string } | undefined;
  return after?.title || before?.title || `${entry.entityId.slice(0, 16)}...`;
}

/** Aggregates all buckets into entries sorted by timestamp (newest first). */
export function aggregateEntries(buckets: AuditEntriesBySource): AuditLogAlpha1[] {
  return Object.values(buckets)
    .flat()
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

/** Filters the buckets by source (or all) and caps the list. */
export function filterEntriesBySource(
  buckets: AuditEntriesBySource,
  source: AuditSource | 'all',
  limit = 20,
): AuditLogAlpha1[] {
  if (source === 'all') return aggregateEntries(buckets).slice(0, limit);
  return (buckets[source] ?? []).slice(0, limit);
}

/** Reads the shared buckets signal (tracked). */
export function auditEntriesBySource(): AuditEntriesBySource {
  return auditBucketsSignal()();
}
