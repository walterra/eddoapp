import { useQuery } from '@tanstack/react-query';

import { fetchActiveTodoIds } from '../api/http';

interface UseTimeTrackingActiveParams {
  enabled?: boolean;
}

/**
 * Fetches IDs of todos with active time tracking (running entry).
 * The server filters running entries and returns only the matching IDs.
 *
 * @param enabled - Whether the query should run
 * @returns TanStack Query result with active todo IDs
 */
export function useTimeTrackingActive({ enabled = true }: UseTimeTrackingActiveParams = {}) {
  return useQuery({
    queryKey: ['todos', 'byTimeTrackingActive'],
    queryFn: fetchActiveTodoIds,
    enabled,
  });
}
