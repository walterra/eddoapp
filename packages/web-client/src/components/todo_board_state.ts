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

/** Computes the todo view container classes, dimming content while a refresh is in flight. */
export function getTodoViewContainerClass(isDimming: boolean): string {
  const opacity = isDimming ? 'opacity-50' : 'opacity-100';
  return `bg-neutral-50 dark:bg-neutral-800 transition-opacity duration-200 ${opacity}`;
}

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
  const hasTodosData = todosQuery.data !== undefined;
  // Full-screen spinner only for cold loads without any data.
  const showLoadingSpinner = useDelayedLoading(todosQuery.isLoading && !hasTodosData);
  // Keep placeholder content visible while a range refresh is in flight;
  // dim it after the flicker guard to signal loading without replacing content.
  const isDimming = useDelayedLoading(todosQuery.isFetching && hasTodosData);
  const viewContainerClass = getTodoViewContainerClass(isDimming);
  const queryError = todosQuery.error || activitiesQuery.error;

  return {
    todos,
    activities,
    timeTrackingActive,
    outdatedTodosMemo,
    isLoading,
    showLoadingSpinner,
    isDimming,
    viewContainerClass,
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
