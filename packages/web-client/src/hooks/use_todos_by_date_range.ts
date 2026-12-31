/**
 * Hook for fetching todos in a date range, backed by the ordito
 * todosInRange resource.
 *
 * Uses date-only strings (YYYY-MM-DD) for comparison to avoid timezone
 * issues. Cached todos from other ranges render as placeholders while the
 * exact range loads, and adjacent ranges are prefetched in the background
 * (requestIdleCallback) with auto-detected range type.
 *
 * ordito gap (walterra/ordito): the resource cache has no per-entry
 * eviction, so the react-query MAX_CACHED_RANGES cleanup is dropped;
 * navigated ranges accumulate for the session.
 */

import { peekResource } from '@orditojs/core';
import { useEffect, useMemo } from 'react';

import type { Todo } from '@eddo/core-shared';

import { placeholderTodosForRange, todosInRange, todosRangeKey } from '../ordito/todo_resources';
import { type ResourceResult, useResourceResult } from './use_resource_result';

interface UseTodosByDateRangeParams {
  /** Start date in YYYY-MM-DD format */
  startDate: string;
  /** End date in YYYY-MM-DD format */
  endDate: string;
  enabled?: boolean;
}

/** Result of the todos-by-date-range hook. */
export type TodosByDateRangeResult = ResourceResult<Todo[]>;

type DateRange = { start: string; end: string };

const formatDateOnly = (year: number, month: number, day: number): string => {
  return new Date(Date.UTC(year, month, day)).toISOString().split('T')[0] ?? '1970-01-01';
};

const parseDateOnly = (dateOnly: string): Date => {
  const [year = 1970, month = 1, day = 1] = dateOnly.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};

const addDaysToDateOnly = (dateOnly: string, days: number): string => {
  const date = parseDateOnly(dateOnly);
  return formatDateOnly(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days);
};

type RangeType = 'day' | 'week' | 'month' | 'year' | 'custom';

/** Detects the range type based on start/end dates */
function detectRangeType(startDate: string, endDate: string): RangeType {
  const diffDays = Math.round(
    (parseDateOnly(endDate).getTime() - parseDateOnly(startDate).getTime()) / (1000 * 60 * 60 * 24),
  );

  if (diffDays === 0) return 'day';
  if (diffDays >= 6 && diffDays <= 7) return 'week';
  if (diffDays >= 27 && diffDays <= 31) return 'month';
  if (diffDays >= 364 && diffDays <= 366) return 'year';
  return 'custom';
}

/** Gets prev/next day ranges */
function getAdjacentDays(startDate: string, endDate: string): DateRange[] {
  const prev = addDaysToDateOnly(startDate, -1);
  const next = addDaysToDateOnly(endDate, 1);

  return [
    { start: prev, end: prev },
    { start: next, end: next },
  ];
}

/** Gets prev/next week ranges */
function getAdjacentWeeks(startDate: string, endDate: string): DateRange[] {
  const prevStart = addDaysToDateOnly(startDate, -7);
  const nextStart = addDaysToDateOnly(endDate, 1);

  return [
    { start: prevStart, end: addDaysToDateOnly(prevStart, 6) },
    { start: nextStart, end: addDaysToDateOnly(nextStart, 6) },
  ];
}

/** Gets prev/next month ranges */
function getAdjacentMonths(startD: Date, endD: Date): DateRange[] {
  const prevStart = formatDateOnly(startD.getUTCFullYear(), startD.getUTCMonth() - 1, 1);
  const prevEnd = formatDateOnly(startD.getUTCFullYear(), startD.getUTCMonth(), 0);
  const nextStart = formatDateOnly(endD.getUTCFullYear(), endD.getUTCMonth() + 1, 1);
  const nextEnd = formatDateOnly(endD.getUTCFullYear(), endD.getUTCMonth() + 2, 0);

  return [
    { start: prevStart, end: prevEnd },
    { start: nextStart, end: nextEnd },
  ];
}

/** Gets prev/next year ranges */
function getAdjacentYears(startD: Date): DateRange[] {
  const prevYear = startD.getUTCFullYear() - 1;
  const nextYear = startD.getUTCFullYear() + 1;

  return [
    { start: formatDateOnly(prevYear, 0, 1), end: formatDateOnly(prevYear, 11, 31) },
    { start: formatDateOnly(nextYear, 0, 1), end: formatDateOnly(nextYear, 11, 31) },
  ];
}

/** Gets adjacent ranges based on detected range type */
function getAdjacentRanges(startDate: string, endDate: string): DateRange[] {
  const rangeType = detectRangeType(startDate, endDate);
  const startD = parseDateOnly(startDate);
  const endD = parseDateOnly(endDate);

  switch (rangeType) {
    case 'day':
      return getAdjacentDays(startDate, endDate);
    case 'week':
      return getAdjacentWeeks(startDate, endDate);
    case 'month':
      return getAdjacentMonths(startD, endD);
    case 'year':
      return getAdjacentYears(startD);
    default:
      return []; // Custom ranges: don't prefetch
  }
}

/** Schedules a callback on idle time; returns the cancel function. */
function scheduleIdle(callback: () => void): () => void {
  if (typeof requestIdleCallback !== 'undefined') {
    const idleId = requestIdleCallback(callback, { timeout: 3000 });
    return () => cancelIdleCallback(idleId);
  }
  const timerId = setTimeout(callback, 100);
  return () => clearTimeout(timerId);
}

/**
 * Prefetches adjacent date ranges in the background using requestIdleCallback.
 * Automatically detects range type (day/week/month) and prefetches prev/next.
 * Skips ranges whose resource already holds data.
 */
function usePrefetchAdjacentRanges(
  startDate: string,
  endDate: string,
  enabled: boolean,
  isLoading: boolean,
): void {
  useEffect(() => {
    if (!enabled || isLoading) return;

    // Track scheduled tasks so unmount cancels pending prefetches
    const cancelTasks: Array<() => void> = [];

    const prefetchRange = (start: string, end: string) => {
      // Skip if the range resource already holds data
      if (peekResource<Todo[]>(todosRangeKey(start, end)) !== undefined) return;

      cancelTasks.push(
        scheduleIdle(() => {
          // Ignore prefetch errors - not critical
          void todosInRange(start, end)
            .refresh()
            .catch(() => undefined);
        }),
      );
    };

    // Get adjacent ranges based on current range type (day/week/month)
    const adjacentRanges = getAdjacentRanges(startDate, endDate);
    adjacentRanges.forEach((range) => prefetchRange(range.start, range.end));

    return () => cancelTasks.forEach((cancel) => cancel());
  }, [startDate, endDate, enabled, isLoading]);
}

/**
 * Fetches todos for a date range from the server via GET /api/todos?start&end.
 * Uses date-only strings (YYYY-MM-DD) for comparison to avoid timezone issues.
 *
 * Features:
 * - placeholder data from cached ranges for instant navigation feedback
 * - background prefetch of adjacent ranges using requestIdleCallback
 * - auto-detects range type (day/week/month) and prefetches prev/next
 *
 * @param startDate - Start date in YYYY-MM-DD format
 * @param endDate - End date in YYYY-MM-DD format
 * @param enabled - Whether the query should run
 * @return query-result view with todos data
 */
export function useTodosByDateRange({
  startDate,
  endDate,
  enabled = true,
}: UseTodosByDateRangeParams): TodosByDateRangeResult {
  const source = useMemo(() => todosInRange(startDate, endDate), [startDate, endDate]);
  const result = useResourceResult(source, enabled);

  // Show cached todos from other date ranges as placeholder while loading
  // This provides instant feedback when navigating between weeks
  const placeholder = useMemo(
    () => placeholderTodosForRange(startDate, endDate),
    [startDate, endDate],
  );
  const data = result.data ?? placeholder;

  // Prefetch adjacent ranges in background after current query settles
  usePrefetchAdjacentRanges(startDate, endDate, enabled, result.isLoading);

  return { ...result, data };
}
