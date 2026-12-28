/**
 * Stream-owned store for audit log entries bucketed by source.
 *
 * The audit SSE stream (use_audit_log_stream) and the initial by-source
 * fetch (use_audit_log_data) merge their entries into this kernel signal.
 * React consumers mirror it with useOrditoSignal; plain reads use
 * peekAuditBuckets().
 */

import { signal, type Signal } from '@orditojs/core';

import type { AuditLogAlpha1, AuditSource } from '@eddo/core-shared';

/** Audit log entry from the API or stream. */
export type AuditEntry = AuditLogAlpha1;

/** Entries grouped by source. */
export type AuditEntriesBySource = Record<AuditSource, AuditEntry[]>;

/** All audit sources, in bucket order. */
export const AUDIT_SOURCES: readonly AuditSource[] = [
  'web',
  'mcp',
  'telegram',
  'github-sync',
  'rss-sync',
  'email-sync',
] as const;

/** Creates empty buckets for all sources. */
export function createEmptyBuckets(): AuditEntriesBySource {
  return {
    web: [],
    mcp: [],
    telegram: [],
    'github-sync': [],
    'rss-sync': [],
    'email-sync': [],
  };
}

/** Adds one entry to its source bucket, keeping the bucket within the cap. */
function addEntryToBuckets(
  buckets: AuditEntriesBySource,
  entry: AuditEntry,
  maxPerSource: number,
): AuditEntriesBySource {
  const source = entry.source;
  if (!AUDIT_SOURCES.includes(source)) return buckets;
  const currentBucket = buckets[source] ?? [];
  return { ...buckets, [source]: [entry, ...currentBucket].slice(0, maxPerSource) };
}

const buckets = signal<AuditEntriesBySource>(createEmptyBuckets());

/**
 * The kernel signal holding the stream buckets.
 *
 * @return the signal for tracked/reactive reads
 */
export function auditBucketsSignal(): Signal<AuditEntriesBySource> {
  return buckets;
}

/** Untracked read of the current stream buckets. */
export function peekAuditBuckets(): AuditEntriesBySource {
  return buckets.peek();
}

/**
 * Adds stream entries to the buckets, batched in one signal write.
 *
 * @param entries newly received audit entries
 * @param maxPerSource maximum entries kept per source bucket
 */
export function addAuditEntries(entries: readonly AuditEntry[], maxPerSource: number): void {
  buckets.update((current) =>
    entries.reduce((acc, entry) => addEntryToBuckets(acc, entry, maxPerSource), current),
  );
}

/**
 * Merges freshly fetched initial entries into the buckets, keeping newest.
 *
 * @param initial entries fetched from the by-source endpoint
 * @param maxPerSource maximum entries kept per source bucket
 */
export function mergeInitialAuditBuckets(
  initial: AuditEntriesBySource,
  maxPerSource: number,
): void {
  buckets.update((current) => {
    const merged = createEmptyBuckets();
    for (const source of AUDIT_SOURCES) {
      const combined = [...(current[source] ?? []), ...(initial[source] ?? [])];
      const seen = new Set<string>();
      const deduped: AuditEntry[] = [];
      for (const entry of combined) {
        if (!seen.has(entry._id)) {
          seen.add(entry._id);
          deduped.push(entry);
        }
      }
      merged[source] = deduped
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
        .slice(0, maxPerSource);
    }
    return merged;
  });
}

/** Resets the buckets to empty (tests, cache resets). */
export function resetAuditStreamStore(): void {
  buckets.set(createEmptyBuckets());
}
