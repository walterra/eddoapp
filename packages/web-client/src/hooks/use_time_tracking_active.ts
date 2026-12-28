/**
 * Hook for active time-tracking todo IDs, backed by the ordito
 * activeTodoIdsResource (key ["todos", "active"]).
 *
 * The server filters running entries and returns only the matching IDs.
 */

import { useMemo } from 'react';

import { activeTodoIdsResource } from '../ordito/todo_resources';
import { type ResourceResult, useResourceResult } from './use_resource_result';

interface UseTimeTrackingActiveParams {
  enabled?: boolean;
}

/** Result of the time-tracking-active hook. */
export type TimeTrackingActiveResult = ResourceResult<string[]>;

/**
 * Fetches IDs of todos with active time tracking (running entry).
 *
 * @param enabled - Whether the query should run
 * @return query-result view with active todo IDs
 */
export function useTimeTrackingActive({
  enabled = true,
}: UseTimeTrackingActiveParams = {}): TimeTrackingActiveResult {
  const source = useMemo(() => activeTodoIdsResource(), []);
  return useResourceResult(source, enabled);
}
