/**
 * ordito resource port for weekly activity (time-tracking) windows.
 *
 * Activities derive from todos, so every window resource is keyed under the
 * ["todos"] prefix the changes bridge invalidates.
 */

import { type Resource } from '@orditojs/core';

import { type Activity, getUtcRangeForTimeZoneDate, type Todo } from '@eddo/core-shared';

import { fetchActivityTodos } from '../api/http';
import { activityRangeKey } from './todo_resources';
import { trackedResource } from './tracked_resource';

/** UTC window an activity query maps onto. */
export interface ActivityWindow {
  endKey: string;
  startKey: string;
}

/** Converts local date boundaries to the UTC range used for overlap checks. */
export function buildActivityWindow(
  startDate: string,
  endDate: string,
  timeZone: string,
): ActivityWindow {
  const startRange = getUtcRangeForTimeZoneDate(startDate, timeZone);
  const endRange = getUtcRangeForTimeZoneDate(endDate, timeZone);
  return { startKey: startRange.start, endKey: endRange.end };
}

/** Expands activity entries overlapping the window and sorts by start time. */
export function expandActivities(todos: Todo[], window: ActivityWindow): Activity[] {
  const activities: Activity[] = [];
  for (const todo of todos) {
    for (const [from, to] of Object.entries(todo.active)) {
      const effectiveTo = to ?? new Date().toISOString();
      const overlapsRange = from <= window.endKey && effectiveTo >= window.startKey;
      if (overlapsRange) {
        activities.push({ doc: todo, from, id: todo._id, to });
      }
    }
  }
  activities.sort((a, b) => a.from.localeCompare(b.from));
  return activities;
}

/**
 * Fetches activities (time-tracking entries) overlapping a local week.
 *
 * @param startDate local start date (YYYY-MM-DD)
 * @param endDate local end date (YYYY-MM-DD)
 * @param timeZone IANA timezone for local day boundaries
 * @return resource expanding overlapping entries client-side
 */
export function activitiesForWindow(
  startDate: string,
  endDate: string,
  timeZone: string,
): Resource<Activity[]> {
  const window = buildActivityWindow(startDate, endDate, timeZone);
  return trackedResource<Activity[]>(
    async (signal) => {
      const todos = await fetchActivityTodos(window.startKey, window.endKey);
      void signal;
      return expandActivities(todos, window);
    },
    { key: activityRangeKey(window.startKey, window.endKey, timeZone) },
  );
}
