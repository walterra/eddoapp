/**
 * Activities resource for the ordito board view.
 *
 * The server endpoint /api/todos/activities returns the todos whose active
 * (time-tracking) entries overlap a UTC window; the resource expands those
 * entries into Activity records client-side, mirroring
 * use_activities_by_week.ts: an open entry counts as running until now, and
 * window bounds come from timezone-local day boundaries. Duration aggregates
 * reuse core-shared's formatter so board numbers match the React board.
 */

import { resource, type Resource } from '@orditojs/core';

import {
  getFormattedDurationForActivities,
  getSystemTimeZone,
  getUtcRangeForTimeZoneDate,
  type Activity,
  type Todo,
} from '@eddo/core-shared';

import { fetchActivityTodos } from '../../../api/http';
import { CONTEXT_DEFAULT } from '../../../constants';
import { orditoKey } from '../../todo_resources';

/** UTC window an activity range query covers. */
export interface ActivityWindow {
  /** Inclusive UTC window start. */
  readonly startKey: string;
  /** Inclusive UTC window end. */
  readonly endKey: string;
}

/**
 * Builds the UTC overlap window for a date-only range.
 *
 * @param startDate first day of the query range (YYYY-MM-DD)
 * @param endDate last day of the query range (YYYY-MM-DD)
 * @param timeZone IANA timezone for local day boundaries
 * @return the UTC window bounds
 */
export function activityWindow(
  startDate: string,
  endDate: string,
  timeZone: string = getSystemTimeZone(),
): ActivityWindow {
  return {
    startKey: getUtcRangeForTimeZoneDate(startDate, timeZone).start,
    endKey: getUtcRangeForTimeZoneDate(endDate, timeZone).end,
  };
}

/**
 * Expands activity entries overlapping the window into Activity records.
 *
 * An entry with a null end is open-ended; its effective end is now. Entries
 * are sorted by start time ascending.
 *
 * @param todos todos carrying active entries
 * @param window the UTC overlap window
 * @return expanded activities sorted by from
 */
export function expandActivities(todos: readonly Todo[], window: ActivityWindow): Activity[] {
  const activities: Activity[] = [];
  const now = new Date().toISOString();
  for (const todo of todos) {
    for (const [from, to] of Object.entries(todo.active)) {
      const effectiveTo = to ?? now;
      const overlapsRange = from <= window.endKey && effectiveTo >= window.startKey;
      if (overlapsRange) {
        activities.push({ doc: todo, from, id: todo._id, to });
      }
    }
  }
  return activities.sort((a, b) => a.from.localeCompare(b.from));
}

/**
 * Fetches activities overlapping a date range as a keyed resource.
 *
 * @param startDate first day of the query range (YYYY-MM-DD)
 * @param endDate last day of the query range (YYYY-MM-DD)
 * @param timeZone IANA timezone for local day boundaries
 * @return keyed resource of expanded activities
 */
export function activitiesResource(
  startDate: string,
  endDate: string,
  timeZone: string = getSystemTimeZone(),
): Resource<Activity[]> {
  const window = activityWindow(startDate, endDate, timeZone);
  return resource<Activity[]>(
    async () => expandActivities(await fetchActivityTodos(window.startKey, window.endKey), window),
    { key: orditoKey('todos', 'activities', window.startKey, window.endKey) },
  );
}

/**
 * Total formatted tracking duration per context.
 *
 * @param activities activities to aggregate
 * @return context name to formatted duration ("1h 2m"); '' when no activities
 */
export function durationsByContext(activities: readonly Activity[]): Record<string, string> {
  const byContext = new Map<string, Activity[]>();
  for (const activity of activities) {
    const context = activity.doc.context ?? CONTEXT_DEFAULT;
    const existing = byContext.get(context) ?? [];
    existing.push(activity);
    byContext.set(context, existing);
  }
  return Object.fromEntries(
    Array.from(byContext.entries()).map(([context, entries]) => [
      context,
      getFormattedDurationForActivities(entries),
    ]),
  );
}

/**
 * Formatted tracking duration per context and date.
 *
 * @param activities activities to aggregate
 * @return context name to (date to formatted duration) maps
 */
export function durationsByContextAndDate(
  activities: readonly Activity[],
): Map<string, Map<string, string>> {
  const byContext = new Map<string, Map<string, Activity[]>>();
  for (const activity of activities) {
    const contextKey = activity.doc.context ?? CONTEXT_DEFAULT;
    const context = byContext.get(contextKey) ?? new Map<string, Activity[]>();
    const date = activity.from.slice(0, 10);
    const existing = context.get(date) ?? [];
    existing.push(activity);
    context.set(date, existing);
    byContext.set(contextKey, context);
  }
  const formatted = new Map<string, Map<string, string>>();
  for (const [context, dates] of byContext) {
    const perDate = new Map<string, string>();
    for (const [date, entries] of dates) {
      perDate.set(date, getFormattedDurationForActivities(entries));
    }
    formatted.set(context, perDate);
  }
  return formatted;
}
