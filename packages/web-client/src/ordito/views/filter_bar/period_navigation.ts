/**
 * Period navigation for the ordito filter bar.
 *
 * Mirrors the React semantics: getPeriodLabel/navigatePeriod in
 * src/components/todo_filters_helpers.ts and calculateDateRange in
 * todo_board_helpers.ts. Date-range derivation reuses the ordito board's
 * time_range.ts (rangeForSelection): the React period names map onto the
 * board's period names one-to-one, so the day/week/month/year/custom/
 * all-time rules — including the week fallback for incomplete custom
 * bounds and the fixed 2000-2099 all-time window — stay in one place.
 */

import { add, format, getISOWeek, sub } from 'date-fns';

import type { DateRange } from '../board/board_columns';
import { type TimeRangePeriod, rangeForSelection } from '../board/time_range';
import type { TimeRange, TimeRangeType } from './filter_bar_types';

/** Maps React period names onto the board view's period names. */
export function toBoardPeriod(type: TimeRangeType): TimeRangePeriod {
  switch (type) {
    case 'current-day':
      return 'day';
    case 'current-week':
      return 'week';
    case 'current-month':
      return 'month';
    case 'current-year':
      return 'year';
    case 'all-time':
      return 'all-time';
    case 'custom':
      return 'custom';
    default:
      return 'week';
  }
}

/**
 * Derives the query range for a selection.
 *
 * @param currentDate the navigation anchor date
 * @param timeRange the selected time range
 * @return inclusive date-only range ({ start, end })
 */
export function deriveDateRange(currentDate: Date, timeRange: TimeRange): DateRange {
  return rangeForSelection(currentDate, {
    type: toBoardPeriod(timeRange.type),
    startDate: timeRange.startDate,
    endDate: timeRange.endDate,
  });
}

/** Returns the day span of a custom range, or 0 when bounds are incomplete. */
export function customRangeDays(timeRange: TimeRange): number {
  if (!timeRange.startDate || !timeRange.endDate) return 0;
  const start = new Date(timeRange.startDate);
  const end = new Date(timeRange.endDate);
  return (end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24);
}

/**
 * Formats the period label for the navigation display.
 *
 * @param currentDate the navigation anchor date
 * @param timeRange the selected time range
 * @return label text ("Dec 24, 2026", "CW52", "2026", "All Time", …)
 */
export function getPeriodLabel(currentDate: Date, timeRange: TimeRange): string {
  switch (timeRange.type) {
    case 'current-day':
      return format(currentDate, 'MMM d, yyyy');
    case 'current-week':
      return `CW${getISOWeek(currentDate)}`;
    case 'current-month':
      return format(currentDate, 'MMM yyyy');
    case 'current-year':
      return format(currentDate, 'yyyy');
    case 'custom':
      if (timeRange.startDate && timeRange.endDate) {
        const start = format(new Date(timeRange.startDate), 'MMM d');
        const end = format(new Date(timeRange.endDate), 'MMM d, yyyy');
        return `${start} - ${end}`;
      }
      return 'Custom Range';
    case 'all-time':
      return 'All Time';
    default:
      return 'Period';
  }
}

/**
 * Shifts the anchor date to the previous or next period.
 *
 * @param currentDate the current anchor date
 * @param timeRange the selected time range
 * @param direction navigation direction
 * @return the shifted anchor date (unchanged for all-time)
 */
export function navigatePeriod(
  currentDate: Date,
  timeRange: TimeRange,
  direction: 'prev' | 'next',
): Date {
  const addOrSub = direction === 'next' ? add : sub;
  switch (timeRange.type) {
    case 'current-day':
      return addOrSub(currentDate, { days: 1 });
    case 'current-week':
      return addOrSub(currentDate, { weeks: 1 });
    case 'current-month':
      return addOrSub(currentDate, { months: 1 });
    case 'current-year':
      return addOrSub(currentDate, { years: 1 });
    case 'custom':
      return addOrSub(currentDate, { days: customRangeDays(timeRange) });
    default:
      return currentDate;
  }
}

/**
 * Reports whether period navigation applies to a range.
 *
 * @param timeRange the selected time range
 * @return false for all-time (prev/next and arrow keys are inert)
 */
export function canNavigate(timeRange: TimeRange): boolean {
  return timeRange.type !== 'all-time';
}
