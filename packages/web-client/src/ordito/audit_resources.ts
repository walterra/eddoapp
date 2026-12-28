/**
 * ordito resource ports for audit log reads.
 *
 * Two read shapes: the initial by-source bucket fetch and the by-id batch
 * fetch used by the graph view. Stream-received entries live in the
 * audit_stream_store signal, not in these resources.
 */

import { resourceKey, type Resource } from '@orditojs/core';

import type { AuditLogAlpha1 } from '@eddo/core-shared';

import { apiRequest } from '../api/http';
import { createEmptyBuckets, type AuditEntriesBySource } from './audit_stream_store';
import { trackedResource } from './tracked_resource';

/** Response of the audit by-source endpoint. */
export interface AuditLogBySourceResponse {
  entriesBySource: AuditEntriesBySource;
}

/** Serialized resource key for the initial by-source fetch. */
export function auditBySourceKey(limitPerSource: number): string {
  return resourceKey('audit', 'bySource', limitPerSource);
}

/** Serialized resource key for an id-batch fetch. */
export function auditByIdsKey(sortedIdsKey: string): string {
  return resourceKey('audit', 'byIds', sortedIdsKey);
}

/**
 * Fetches audit entries grouped by source as a keyed resource.
 *
 * @param limitPerSource maximum entries per source bucket
 * @return the by-source resource
 */
export function auditBySourceResource(limitPerSource: number): Resource<AuditLogBySourceResponse> {
  return trackedResource<AuditLogBySourceResponse>(
    async (signal) => {
      const query = `?limitPerSource=${limitPerSource}`;
      return apiRequest<AuditLogBySourceResponse>(`/api/audit-log/by-source${query}`, { signal });
    },
    { key: auditBySourceKey(limitPerSource) },
  );
}

/**
 * Fetches audit entries by their document ids as a keyed resource.
 *
 * @param auditIds entry ids to fetch (order irrelevant, key is sorted)
 * @return the by-ids resource
 */
export function auditByIdsResource(auditIds: readonly string[]): Resource<AuditLogAlpha1[]> {
  const sorted = [...auditIds].sort();
  const idsParam = encodeURIComponent(sorted.join(','));
  return trackedResource<AuditLogAlpha1[]>(
    async (signal) => {
      const response = await apiRequest<{ entries: AuditLogAlpha1[]; hasMore: boolean }>(
        `/api/audit-log?ids=${idsParam}`,
        { signal },
      );
      return response.entries;
    },
    { key: auditByIdsKey(sorted.join(',')) },
  );
}

/** Empty buckets factory re-export for consumers of the audit surface. */
export { createEmptyBuckets };
