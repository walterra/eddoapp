/**
 * Shared filter-bar types.
 *
 * Value spaces mirror the React components so persisted preferences stay
 * compatible: completion status (src/components/status_filter.tsx),
 * time-tracking state (src/components/time_tracking_filter.tsx), and the
 * time range (src/components/time_range_filter.tsx).
 */

import type { ViewMode } from '@eddo/core-shared';

/** Completion status filter values (React parity: status_filter.tsx). */
export type CompletionStatus = 'all' | 'incomplete' | 'completed';

/** Time-tracking state filter values (React parity: time_tracking_filter.tsx). */
export type TimeTrackingStatus = 'all' | 'tracking' | 'not-tracking';

/** Time-range period values (React parity: time_range_filter.tsx). */
export type TimeRangeType =
  'current-day' | 'current-week' | 'current-month' | 'current-year' | 'all-time' | 'custom';

/** Time-range selection: a period plus optional custom bounds. */
export interface TimeRange {
  readonly type: TimeRangeType;
  /** Custom range start (YYYY-MM-DD); only meaningful for `custom`. */
  readonly startDate?: string;
  /** Custom range end (YYYY-MM-DD); only meaningful for `custom`. */
  readonly endDate?: string;
}

/** Preference keys written by the filter bar (React parity: use_filter_preferences.ts). */
export interface FilterPreferenceUpdate {
  readonly selectedTags?: string[];
  readonly selectedContexts?: string[];
  readonly selectedStatus?: CompletionStatus;
  readonly selectedTimeTracking?: TimeTrackingStatus;
  readonly selectedTimeRange?: TimeRange;
  /** ISO timestamp of the navigation anchor date. */
  readonly currentDate?: string;
  /** View mode preference (React parity: use_view_preferences.ts). */
  readonly viewMode?: ViewMode;
}

/** Stored profile preferences relevant to the filter bar. */
export interface StoredFilterPreferences {
  readonly selectedTags?: string[];
  readonly selectedContexts?: string[];
  readonly selectedStatus?: string;
  readonly selectedTimeTracking?: string;
  readonly selectedTimeRange?: TimeRange;
  readonly currentDate?: string;
  readonly viewMode?: string;
  readonly tableColumns?: readonly string[];
  readonly timezone?: string;
}

export type { ViewMode };
