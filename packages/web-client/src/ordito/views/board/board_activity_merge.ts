/**
 * Merging of activity rows into the ordito board columns.
 *
 * Mirrors the React board pipeline (todo_board_helpers.ts + todo_board_columns.tsx):
 * todos and activities are filtered by the same criteria, grouped by context
 * and date (todo due date vs. activity start), deduplicated by todo id within
 * a date group, and sorted by title. Activities whose todo is absent from the
 * group render as activity-only rows. Durations aggregate per column and date.
 */

import { type Activity, type Todo, getFormattedDurationForActivities } from '@eddo/core-shared';

import { CONTEXT_DEFAULT } from '../../../constants';
import { type BoardFilter, filterBoardTodos } from './board_columns';

/** One rendered row inside a date group: a todo or an activity-only row. */
export interface BoardEntry {
  /** Whether the row renders a bare activity record instead of a todo card. */
  readonly kind: 'todo' | 'activity';
  /** The todo the row is anchored on. */
  readonly todo: Todo;
  /** The activity record, present only on activity-only rows. */
  readonly activity: Activity | null;
}

/** Date group with merged entries and the group's tracked duration. */
export interface MergedDateGroup {
  /** Due/start date (YYYY-MM-DD). */
  readonly date: string;
  /** Deduplicated rows sorted by title. */
  readonly entries: BoardEntry[];
  /** Formatted duration of that date's activities. */
  readonly duration: string;
}

/** Context column with merged groups and the column's tracked duration. */
export interface MergedColumn {
  /** GTD context name. */
  readonly context: string;
  /** Date groups sorted by date. */
  readonly groups: MergedDateGroup[];
  /** Formatted duration of all activities in the column. */
  readonly duration: string;
}

/** Internal bucket: todos and activities sharing one context and date. */
interface GroupBucket {
  todos: Todo[];
  activities: Activity[];
}

/** Checks whether an activity's todo passes the shared filter criteria. */
function activityPassesFilter(activity: Activity, filter: BoardFilter): boolean {
  const todo = activity.doc;
  if (filter.contexts.length > 0 && !filter.contexts.includes(todo.context || CONTEXT_DEFAULT)) {
    return false;
  }
  if (filter.status === 'completed' && todo.completed === null) return false;
  if (filter.status === 'incomplete' && todo.completed !== null) return false;
  if (filter.tags.length > 0 && !filter.tags.some((tag) => todo.tags.includes(tag))) {
    return false;
  }
  return true;
}

/** Builds the context+date buckets from filtered todos and activities. */
function bucketByContextAndDate(
  todos: readonly Todo[],
  activities: readonly Activity[],
): Map<string, Map<string, GroupBucket>> {
  const byContext = new Map<string, Map<string, GroupBucket>>();
  const bucketFor = (context: string, date: string): GroupBucket => {
    const dates = byContext.get(context) ?? new Map<string, GroupBucket>();
    const bucket = dates.get(date) ?? { todos: [], activities: [] };
    dates.set(date, bucket);
    byContext.set(context, dates);
    return bucket;
  };
  for (const todo of todos) {
    bucketFor(todo.context || CONTEXT_DEFAULT, todo.due.slice(0, 10)).todos.push(todo);
  }
  for (const activity of activities) {
    bucketFor(activity.doc.context || CONTEXT_DEFAULT, activity.from.slice(0, 10)).activities.push(
      activity,
    );
  }
  return byContext;
}

/** Title used to sort rows within a date group. */
function entryTitle(entry: BoardEntry): string {
  return entry.todo.title;
}

/** Builds the merged, deduplicated, title-sorted entries of one bucket. */
function mergeBucket(bucket: GroupBucket): BoardEntry[] {
  const todoIds = new Set(bucket.todos.map((todo) => todo._id));
  const entries: BoardEntry[] = bucket.todos.map((todo) => ({
    kind: 'todo' as const,
    todo,
    activity: null,
  }));
  const seenActivityIds = new Set<string>();
  for (const activity of bucket.activities) {
    if (todoIds.has(activity.doc._id) || seenActivityIds.has(activity.doc._id)) continue;
    seenActivityIds.add(activity.doc._id);
    entries.push({ kind: 'activity', todo: activity.doc, activity });
  }
  return entries.sort((a, b) => entryTitle(a).localeCompare(entryTitle(b)));
}

/**
 * Builds board columns with activities merged into the date groups.
 *
 * @param todos todos from the current date-range resource
 * @param activities activities overlapping the range window
 * @param filter context, tag and completion criteria
 * @return columns sorted by context; groups sorted by date; rows sorted by title
 */
export function buildMergedBoardColumns(
  todos: readonly Todo[],
  activities: readonly Activity[],
  filter: BoardFilter,
): MergedColumn[] {
  const filteredTodos = filterBoardTodos(todos, filter);
  const filteredActivities = activities.filter((activity) =>
    activityPassesFilter(activity, filter),
  );
  const byContext = bucketByContextAndDate(filteredTodos, filteredActivities);

  return Array.from(byContext.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([context, dates]) => {
      const groups = Array.from(dates.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, bucket]) => ({
          date,
          entries: mergeBucket(bucket),
          duration: getFormattedDurationForActivities(bucket.activities),
        }));
      return {
        context,
        groups,
        duration: getFormattedDurationForActivities(
          Array.from(dates.values()).flatMap((bucket) => bucket.activities),
        ),
      };
    });
}
