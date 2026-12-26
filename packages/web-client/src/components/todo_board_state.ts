/**
 * State management helpers for TodoBoard component
 */
import { type Todo, isLatestVersion } from '@eddo/core-client';
import { useEffect, useMemo, useState } from 'react';

import { useActivitiesByWeek } from '../hooks/use_activities_by_week';
import { useDelayedLoading } from '../hooks/use_delayed_loading';
import { useTimeTrackingActive } from '../hooks/use_time_tracking_active';
import { useTodosByDateRange } from '../hooks/use_todos_by_date_range';
import { useUserTimeZone } from '../hooks/use_user_timezone';
import type { ActivityItem } from './todo_board_helpers';

/**
 * Hook for fetching and processing todo data.
 * Queries run against the server API; the server guarantees the schema.
 */
export function useTodoBoardData({
  startDate,
  endDate,
}: {
  /** Start date in YYYY-MM-DD format */
  startDate: string;
  /** End date in YYYY-MM-DD format */
  endDate: string;
}) {
  const timeZone = useUserTimeZone();
  const todosQuery = useTodosByDateRange({ startDate, endDate });
  const activitiesQuery = useActivitiesByWeek({
    startDate,
    endDate,
    timeZone,
  });
  const timeTrackingQuery = useTimeTrackingActive();

  const activities = useMemo(
    () => (activitiesQuery.data ?? []) as ActivityItem[],
    [activitiesQuery.data],
  );

  const timeTrackingActive = useMemo(
    () => timeTrackingQuery.data ?? ['hide-by-default'],
    [timeTrackingQuery.data],
  );

  const allTodos = useMemo(() => (todosQuery.data ?? []) as Todo[], [todosQuery.data]);

  const todos = useMemo(() => allTodos.filter((d: Todo) => isLatestVersion(d)), [allTodos]);

  const outdatedTodosMemo = useMemo(
    () => allTodos.filter((d: Todo) => !isLatestVersion(d)),
    [allTodos],
  );

  const isLoading = todosQuery.isLoading || activitiesQuery.isLoading;
  // Treat placeholder data (cached overlap) as loading: the real server fetch
  // is still in flight and may return more todos than the placeholder shows.
  const isRangeLoading =
    todosQuery.isFetching && (!todosQuery.data || todosQuery.isPlaceholderData);
  const showLoadingSpinner = useDelayedLoading(isLoading || isRangeLoading);
  const queryError = todosQuery.error || activitiesQuery.error;

  return {
    todos,
    activities,
    timeTrackingActive,
    outdatedTodosMemo,
    isLoading,
    showLoadingSpinner,
    queryError,
    todosQuery,
    activitiesQuery,
  };
}

/**
 * Track outdated todos state
 */
export function useOutdatedTodos(outdatedTodosMemo: Todo[]) {
  const [outdatedTodos, setOutdatedTodos] = useState<Todo[]>([]);

  useEffect(() => {
    setOutdatedTodos(outdatedTodosMemo);
  }, [outdatedTodosMemo]);

  return outdatedTodos;
}

/**
 * Generate download data URL for todos export
 */
export function generateTodosDownloadUrl(todos: Todo[]): string {
  return 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(todos, null, 2));
}
