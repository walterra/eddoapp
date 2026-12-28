/**
 * Hook for fetching weekly activities (time tracking entries), backed by
 * the ordito activitiesForWindow resource.
 *
 * Asks the server for todos whose activity entries overlap the UTC window,
 * then expands entries client-side for timezone-aware rendering.
 */

import { useMemo } from 'react';

import type { Activity } from '@eddo/core-shared';

import { activitiesForWindow } from '../ordito/activity_resources';
import { type ResourceResult, useResourceResult } from './use_resource_result';

interface UseActivitiesByWeekParams {
  /** Start date in YYYY-MM-DD format */
  startDate: string;
  /** End date in YYYY-MM-DD format */
  endDate: string;
  /** IANA timezone for local day boundaries */
  timeZone: string;
  enabled?: boolean;
}

/** Result of the activities-by-week hook. */
export type ActivitiesByWeekResult = ResourceResult<Activity[]>;

/**
 * Fetches activities (time tracking entries) for a date range.
 *
 * @param startDate - Start date in YYYY-MM-DD format
 * @param endDate - End date in YYYY-MM-DD format
 * @param timeZone - IANA timezone for local day boundaries
 * @param enabled - Whether the query should run
 * @return query-result view with activities data
 */
export function useActivitiesByWeek({
  startDate,
  endDate,
  timeZone,
  enabled = true,
}: UseActivitiesByWeekParams): ActivitiesByWeekResult {
  const source = useMemo(
    () => activitiesForWindow(startDate, endDate, timeZone),
    [startDate, endDate, timeZone],
  );
  return useResourceResult(source, enabled);
}
