import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { getUtcRangeForTimeZoneDate, type Activity, type Todo } from '@eddo/core-shared';
import { fetchActivityTodos, type ActivityTodosResponse } from '../api/http';

/** A todo document projected with only its activity entries */
type ActivityTodo = ActivityTodosResponse['todos'][number];

/** Maximum number of activity range queries to keep in cache */
const MAX_CACHED_RANGES = 5;

/** Cleans up old activity queries to prevent memory bloat */
function cleanupOldActivityQueries(queryClient: ReturnType<typeof useQueryClient>): void {
  const allQueries = queryClient.getQueriesData<Activity[]>({
    queryKey: ['activities', 'byActive'],
  });

  if (allQueries.length <= MAX_CACHED_RANGES) return;

  const queryStates = allQueries
    .map(([queryKey]) => ({
      queryKey,
      state: queryClient.getQueryState(queryKey),
    }))
    .filter((q) => q.state)
    .sort((a, b) => (a.state!.dataUpdatedAt || 0) - (b.state!.dataUpdatedAt || 0));

  const toRemove = queryStates.slice(0, queryStates.length - MAX_CACHED_RANGES);
  toRemove.forEach(({ queryKey }) => queryClient.removeQueries({ queryKey, exact: true }));
}

interface UseActivitiesByWeekParams {
  /** Start date in YYYY-MM-DD format */
  startDate: string;
  /** End date in YYYY-MM-DD format */
  endDate: string;
  /** IANA timezone for local day boundaries */
  timeZone: string;
  enabled?: boolean;
}

interface ActivityWindow {
  endKey: string;
  startKey: string;
}

/** Converts local date boundaries to the UTC range used for overlap checks */
function buildActivityWindow(startDate: string, endDate: string, timeZone: string): ActivityWindow {
  const startRange = getUtcRangeForTimeZoneDate(startDate, timeZone);
  const endRange = getUtcRangeForTimeZoneDate(endDate, timeZone);
  return { startKey: startRange.start, endKey: endRange.end };
}

/** Expands activity entries overlapping the window and sorts by start time ascending */
function expandActivities(todos: ActivityTodo[], window: ActivityWindow): Activity[] {
  const activities: Activity[] = [];
  for (const todo of todos) {
    for (const [from, to] of Object.entries(todo.active)) {
      const effectiveTo = to ?? new Date().toISOString();
      const overlapsRange = from <= window.endKey && effectiveTo >= window.startKey;

      if (overlapsRange) {
        activities.push({
          doc: todo as Todo,
          from,
          id: todo._id,
          to,
        });
      }
    }
  }

  activities.sort((a, b) => a.from.localeCompare(b.from));
  return activities;
}

/**
 * Fetches activities (time tracking entries) for a date range.
 * Fetches todos with activity entries from the server, then expands and filters client-side.
 * Converts local date boundaries to UTC for timezone-aware comparisons.
 *
 * @param startDate - Start date in YYYY-MM-DD format
 * @param endDate - End date in YYYY-MM-DD format
 * @param timeZone - IANA timezone for local day boundaries
 * @param enabled - Whether the query should run
 * @returns TanStack Query result with activities data
 */
export function useActivitiesByWeek({
  startDate,
  endDate,
  timeZone,
  enabled = true,
}: UseActivitiesByWeekParams) {
  const queryClient = useQueryClient();

  // Clean up old activity queries to prevent memory bloat
  useEffect(() => {
    cleanupOldActivityQueries(queryClient);
  }, [queryClient, startDate, endDate]);

  return useQuery({
    queryKey: ['activities', 'byActive', startDate, endDate, timeZone],
    queryFn: async () => {
      const todos = await fetchActivityTodos();
      const window = buildActivityWindow(startDate, endDate, timeZone);
      return expandActivities(todos, window);
    },
    enabled,
  });
}
