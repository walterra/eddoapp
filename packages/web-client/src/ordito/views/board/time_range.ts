/**
 * Time-range periods for the ordito board view.
 *
 * Mirrors the React board's time-range semantics (calculateDateRange in
 * todo_board_helpers.ts): day/week/month/year periods derive a date-only
 * range from a reference date, custom carries explicit bounds, all-time spans
 * the fixed 2000-2099 window. Period-aware shifting drives prev/next.
 */

import { type DateRange } from './board_columns';

/** Period granularity offered in the board header. */
export type TimeRangePeriod = 'day' | 'week' | 'month' | 'year' | 'all-time' | 'custom';

/** Header time-range selection: a period plus optional custom bounds. */
export interface TimeRangeSelection {
  /** Selected period. */
  readonly type: TimeRangePeriod;
  /** Custom range start (YYYY-MM-DD); only for `custom`. */
  readonly startDate?: string;
  /** Custom range end (YYYY-MM-DD); only for `custom`. */
  readonly endDate?: string;
}

/** Fixed all-time window matching the React board. */
const ALL_TIME: DateRange = { start: '2000-01-01', end: '2099-12-31' };

/** Formats a date as a local YYYY-MM-DD string. */
export function toDateString(date: Date): string {
  const year = date.getFullYear().toString().padStart(4, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Shifts a date-only string by whole days using UTC arithmetic. */
export function shiftDays(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

/** Adds whole months to a date-only string, clamping to month end. */
export function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const target = new Date(Date.UTC(year!, month! - 1 + months!, 1));
  const daysInMonth = new Date(target.getUTCFullYear(), target.getUTCMonth() + 1, 0).getUTCDate();
  const clampedDay = Math.min(day!, daysInMonth);
  const yyyy = target.getUTCFullYear().toString().padStart(4, '0');
  const mm = String(target.getUTCMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}-${String(clampedDay).padStart(2, '0')}`;
}

/** Returns the Monday-based week containing the reference date. */
export function weekRange(reference: Date): DateRange {
  const daysSinceMonday = (reference.getDay() + 6) % 7;
  const monday = new Date(reference);
  monday.setDate(reference.getDate() - daysSinceMonday);
  const start = toDateString(monday);
  return { start, end: shiftDays(start, 6) };
}

/** Returns the first and last day of the month containing the reference. */
export function monthRange(reference: Date): DateRange {
  const year = reference.getFullYear();
  const month = reference.getMonth();
  const start = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return { start, end: `${start.slice(0, 8)}${String(daysInMonth).padStart(2, '0')}` };
}

/** Returns January 1 to December 31 of the reference date's year. */
export function yearRange(reference: Date): DateRange {
  return { start: `${reference.getFullYear()}-01-01`, end: `${reference.getFullYear()}-12-31` };
}

/**
 * Derives the query range for a header selection.
 *
 * Mirrors calculateDateRange: custom falls back to the current week when its
 * bounds are incomplete; every other period derives from the reference date.
 *
 * @param reference date the period anchors on
 * @param selection header selection (period plus optional custom bounds)
 * @return date-only inclusive range
 */
export function rangeForSelection(reference: Date, selection: TimeRangeSelection): DateRange {
  switch (selection.type) {
    case 'day':
      return { start: toDateString(reference), end: toDateString(reference) };
    case 'week':
      return weekRange(reference);
    case 'month':
      return monthRange(reference);
    case 'year':
      return yearRange(reference);
    case 'all-time':
      return ALL_TIME;
    case 'custom':
      if (selection.startDate && selection.endDate) {
        return { start: selection.startDate, end: selection.endDate };
      }
      return weekRange(reference);
    default:
      return weekRange(reference);
  }
}

/**
 * Shifts a range by whole period units (negative steps move backwards).
 *
 * Day shifts one day per step, week seven, month and year calendar units;
 * custom shifts by week; all-time never moves.
 *
 * @param range the range to shift
 * @param period the period whose unit drives the shift
 * @param steps signed number of period units
 * @return the shifted range
 */
export function shiftRangeByPeriod(
  range: DateRange,
  period: TimeRangePeriod,
  steps: number,
): DateRange {
  if (period === 'all-time' || steps === 0) return range;
  if (period === 'month') {
    return { start: addMonths(range.start, steps), end: addMonths(range.end, steps) };
  }
  if (period === 'year') {
    return { start: addMonths(range.start, 12 * steps), end: addMonths(range.end, 12 * steps) };
  }
  const days = period === 'week' || period === 'custom' ? steps * 7 : steps;
  return { start: shiftDays(range.start, days), end: shiftDays(range.end, days) };
}

/**
 * Human-readable header label for a selection and range.
 *
 * @param selection the header selection
 * @param range the currently queried range
 * @return label text ("Custom range", "Week", "2026-12-21 → 2026-12-27", …)
 */
export function formatRangeLabel(selection: TimeRangeSelection, range: DateRange): string {
  if (selection.type === 'all-time') return 'All time';
  if (selection.type === 'custom') return `${range.start} → ${range.end}`;
  return `${range.start} → ${range.end}`;
}
