/**
 * Hook for fetching audit entries by their IDs (from todo.auditLog arrays).
 * Used by the graph view to show agent activity messages for displayed todos.
 *
 * Optimized to:
 * 1. Check the stream store first (entries already received via stream)
 * 2. Check a bounded by-id entry cache (avoids refetching known entries)
 * 3. Only fetch missing IDs through the ordito auditByIdsResource
 */

import { useEffect, useMemo } from 'react';

import type { AuditLogAlpha1, Todo } from '@eddo/core-shared';

import { auditByIdsResource } from '../ordito/audit_resources';
import { peekAuditBuckets } from '../ordito/audit_stream_store';
import { useAuthState } from '../ordito/views/auth/use_auth_state';
import { aggregateEntries } from './use_audit_log_stream';
import { useResourceResult } from './use_resource_result';

/** Maximum by-id entries kept in the module cache (FIFO eviction). */
const MAX_CACHED_ENTRIES = 500;

/** By-id entry cache shared across hook instances. */
const entryCache = new Map<string, AuditLogAlpha1>();

/** Caches fetched entries with FIFO eviction. */
function cacheEntries(entries: readonly AuditLogAlpha1[]): void {
  for (const entry of entries) {
    entryCache.set(entry._id, entry);
  }
  while (entryCache.size > MAX_CACHED_ENTRIES) {
    const oldest = entryCache.keys().next().value;
    if (oldest === undefined) break;
    entryCache.delete(oldest);
  }
}

/** Extract all unique audit IDs from todos */
function extractAuditIds(todos: Todo[]): string[] {
  const auditIds = new Set<string>();
  for (const todo of todos) {
    if (todo.auditLog) {
      for (const auditId of todo.auditLog) {
        auditIds.add(auditId);
      }
    }
  }
  return Array.from(auditIds);
}

/** Check which audit IDs are already cached vs need fetching */
function partitionCachedAndMissing(auditIds: readonly string[]): {
  cachedEntries: AuditLogAlpha1[];
  missingIds: string[];
} {
  const cached: AuditLogAlpha1[] = [];
  const missing: string[] = [];

  // Get stream store entries (bucketed by source)
  const sseEntries = aggregateEntries(peekAuditBuckets());
  const sseEntriesById = new Map(sseEntries.map((e) => [e._id, e]));

  for (const id of auditIds) {
    // Check the stream store first
    const fromStream = sseEntriesById.get(id);
    if (fromStream) {
      cached.push(fromStream);
      continue;
    }

    // Check the by-id entry cache
    const fromCache = entryCache.get(id);
    if (fromCache) {
      cached.push(fromCache);
      continue;
    }

    missing.push(id);
  }

  return { cachedEntries: cached, missingIds: missing };
}

/** Combine and dedupe entries */
function mergeEntries(
  cachedEntries: AuditLogAlpha1[],
  fetchedEntries: AuditLogAlpha1[] | undefined,
): AuditLogAlpha1[] {
  const fetched = fetchedEntries ?? [];
  const byId = new Map<string, AuditLogAlpha1>();
  for (const entry of [...cachedEntries, ...fetched]) {
    byId.set(entry._id, entry);
  }
  return Array.from(byId.values());
}

interface UseAuditForTodosOptions {
  todos: Todo[];
  enabled?: boolean;
}

/**
 * Fetches audit entries referenced by the todos' auditLog arrays.
 * Checks the stream store and by-id cache before fetching.
 */
export function useAuditForTodos(options: UseAuditForTodosOptions) {
  const { todos, enabled = true } = options;
  const { isAuthenticated } = useAuthState();

  const auditIds = useMemo(() => extractAuditIds(todos), [todos]);

  const { cachedEntries, missingIds } = useMemo(
    () => partitionCachedAndMissing(auditIds),
    [auditIds],
  );

  const sortedIdsKey = useMemo(() => [...missingIds].sort().join(','), [missingIds]);
  const queryEnabled = enabled && isAuthenticated && missingIds.length > 0;

  const source = useMemo(
    () => auditByIdsResource(sortedIdsKey.length > 0 ? sortedIdsKey.split(',') : []),
    [sortedIdsKey],
  );
  const result = useResourceResult(source, queryEnabled);

  // Populate the by-id cache as fetches settle
  useEffect(() => {
    if (result.data) cacheEntries(result.data);
  }, [result.data]);

  const allEntries = useMemo(
    () => mergeEntries(cachedEntries, result.data),
    [cachedEntries, result.data],
  );

  return {
    entries: allEntries,
    isLoading: result.isLoading && missingIds.length > 0,
    error: result.error instanceof Error ? result.error.message : null,
  };
}
