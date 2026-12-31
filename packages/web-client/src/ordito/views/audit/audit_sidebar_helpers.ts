/**
 * Pure helpers for the audit sidebar (ported from components/audit_sidebar_helpers.ts).
 */

import type { AuditAction, AuditLogAlpha1, AuditSource } from '@eddo/core-shared';

import { auditBucketsSignal, type AuditEntriesBySource } from '../../audit_stream_store';

/** Action display config: glyph and label (React ACTION_CONFIG parity). */
export interface AuditActionConfig {
  readonly icon: string;
  readonly label: string;
}

/** Per-action glyph and label; exhaustive over {@link AuditAction}. */
export const ACTION_CONFIG: Record<AuditAction, AuditActionConfig> = {
  create: { icon: '+', label: 'Created' },
  update: { icon: '~', label: 'Updated' },
  delete: { icon: '✕', label: 'Deleted' },
  complete: { icon: '✓', label: 'Completed' },
  uncomplete: { icon: '○', label: 'Reopened' },
  time_tracking_start: { icon: '▶', label: 'Started' },
  time_tracking_stop: { icon: '■', label: 'Stopped' },
};

/** Bi (react-icons/bi) fill-path data for the audit source icons. */
export const SOURCE_ICON_PATHS: Record<AuditSource, string> = {
  web: 'M12 2C6.486 2 2 6.486 2 12s4.486 10 10 10 10-4.486 10-10S17.514 2 12 2zm7.931 9h-2.764a14.67 14.67 0 0 0-1.792-6.243A8.013 8.013 0 0 1 19.931 11zM12.53 4.027c1.035 1.364 2.427 3.78 2.627 6.973H9.03c.139-2.596.994-5.028 2.451-6.974.172-.01.344-.026.519-.026.179 0 .354.016.53.027zm-3.842.7C7.704 6.618 7.136 8.762 7.03 11H4.069a8.013 8.013 0 0 1 4.619-6.273zM4.069 13h2.974c.136 2.379.665 4.478 1.556 6.23A8.01 8.01 0 0 1 4.069 13zm7.381 6.973C10.049 18.275 9.222 15.896 9.041 13h6.113c-.208 2.773-1.117 5.196-2.603 6.972-.182.012-.364.028-.551.028-.186 0-.367-.016-.55-.027zm4.011-.772c.955-1.794 1.538-3.901 1.691-6.201h2.778a8.005 8.005 0 0 1-4.469 6.201z',
  mcp: 'M12 14h6v2h-6zM6.293 9.707 8.586 12l-2.293 2.293 1.414 1.414L11.414 12 7.707 8.293z',
  telegram:
    'M18.944 11.112C18.507 7.67 15.56 5 12 5 9.244 5 6.85 6.611 5.757 9.15 3.609 9.792 2 11.82 2 14c0 2.757 2.243 5 5 5h11c2.206 0 4-1.794 4-4a4.01 4.01 0 0 0-3.056-3.888zM18 17H7c-1.654 0-3-1.346-3-3 0-1.404 1.199-2.756 2.673-3.015l.581-.102.192-.558C8.149 8.274 9.895 7 12 7c2.757 0 5 2.243 5 5v1h1c1.103 0 2 .897 2 2s-.897 2-2 2z',
  'github-sync':
    'M17.5 4C15.57 4 14 5.57 14 7.5c0 1.554 1.025 2.859 2.43 3.315-.146.932-.547 1.7-1.23 2.323-1.946 1.773-5.527 1.935-7.2 1.907V8.837c1.44-.434 2.5-1.757 2.5-3.337C10.5 3.57 8.93 2 7 2S3.5 3.57 3.5 5.5c0 1.58 1.06 2.903 2.5 3.337v6.326c-1.44.434-2.5 1.757-2.5 3.337C3.5 20.43 5.07 22 7 22s3.5-1.57 3.5-3.5c0-.551-.14-1.065-.367-1.529 2.06-.186 4.657-.757 6.409-2.35 1.097-.997 1.731-2.264 1.904-3.768C19.915 10.438 21 9.1 21 7.5 21 5.57 19.43 4 17.5 4zm-12 1.5C5.5 4.673 6.173 4 7 4s1.5.673 1.5 1.5S7.827 7 7 7s-1.5-.673-1.5-1.5zM7 20c-.827 0-1.5-.673-1.5-1.5a1.5 1.5 0 0 1 1.482-1.498l.13.01A1.495 1.495 0 0 1 7 20zM17.5 9c-.827 0-1.5-.673-1.5-1.5S16.673 6 17.5 6s1.5.673 1.5 1.5S18.327 9 17.5 9z',
  'rss-sync': 'M19 20.001C19 11.729 12.271 5 4 5v2c7.168 0 13 5.832 13 13.001h2z',
  'email-sync':
    'M20 4H4c-1.103 0-2 .897-2 2v12c0 1.103.897 2 2 2h16c1.103 0 2-.897 2-2V6c0-1.103-.897-2-2-2zm0 2v.511l-8 6.223-8-6.222V6h16zM4 18V9.044l7.386 5.745a.994.994 0 0 0 1.228 0L20 9.044 20.002 18H4z',
};

/**
 * Resolves the action display config, falling back to the raw action label
 * for unknown server values.
 *
 * @param action the entry action
 * @return glyph and label for the entry meta row
 */
export function actionConfig(action: AuditAction): AuditActionConfig {
  return ACTION_CONFIG[action] ?? { icon: '·', label: action };
}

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
