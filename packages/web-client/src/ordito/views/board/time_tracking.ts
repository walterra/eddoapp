/**
 * Time-tracking start/stop mutation for the ordito board view.
 *
 * Mirrors useToggleTimeTrackingMutation from src/hooks/use_todo_mutations.ts:
 * start adds a `{ ISO-timestamp: null }` entry to the todo's active map,
 * stop stamps the running (null-ended) entry with the completion timestamp.
 * The write goes through the audited toggle mutation (same factory the React
 * reference uses, wired to the module-level audit ref the flyout mutations
 * share), so time_tracking_start/stop entries land in the audit log. The
 * mutation additionally patches the cached todo and the active-ids resource
 * optimistically so the card timer flips before the server answers. Run
 * resolves the freshest cached copy of the todo first: keyed board cards keep
 * their render-time todo object, so the click handler alone would replay a
 * stale active map and re-start an already-running tracker.
 */

import { listResourceKeys, mutation, peekResource, type Mutation } from '@orditojs/core';

import { type Todo } from '@eddo/core-shared';

import { auditedToggleTimeTrackingMutation } from '../../../hooks/use_audited_todo_mutations';
import { activeIdsKey, patchTodoInRanges } from '../../todo_resources';
import { flyoutAuditRef } from '../flyout/flyout_audit_log';

/** Checks whether a todo carries a running (null-ended) tracker entry. */
export function hasRunningTracker(todo: Todo): boolean {
  return Object.values(todo.active).some((entry) => entry === null);
}

/**
 * Returns a copy of the todo with time tracking toggled.
 *
 * Starts tracking when no entry runs; stops the running entry otherwise.
 *
 * @param todo the todo to toggle
 * @param now timestamp stamped onto the entry (defaults to the current time)
 * @return the todo with the updated active map
 */
export function applyTimeTrackingToggle(todo: Todo, now: string = new Date().toISOString()): Todo {
  const active = { ...todo.active };
  if (!hasRunningTracker(todo)) {
    active[now] = null;
    return { ...todo, active };
  }
  const runningEntry = Object.entries(active).find(([, value]) => value === null);
  if (runningEntry) {
    active[runningEntry[0]] = now;
  }
  return { ...todo, active };
}

/**
 * Resolves the freshest cached copy of a todo across cached date ranges.
 *
 * Falls back to the passed todo when no range caches it (fresh mount, tests).
 *
 * @param todo the render-time todo to refresh
 * @return the cached todo when found, otherwise the input
 */
function freshestCachedTodo(todo: Todo): Todo {
  for (const key of listResourceKeys(['todos', 'byDueDate'])) {
    const cached = (peekResource<Todo[]>(key) ?? []).find((entry) => entry._id === todo._id);
    if (cached) return cached;
  }
  return todo;
}

/**
 * Optimistic, audited time-tracking toggle mutation.
 *
 * Persists through auditedToggleTimeTrackingMutation (PUT + audit entry via
 * flyoutAuditRef), keeping the board's optimistic active-ids patch.
 *
 * @return mutation whose run({ todo }) starts/stops tracking with cache rollback on error
 */
export function toggleTimeTrackingMutation(): Mutation<{ todo: Todo }, Todo> {
  const audited = auditedToggleTimeTrackingMutation(flyoutAuditRef);
  // The optimistic hook resolves the freshest pre-toggle todo once; fn PUTs
  // that same snapshot (the audited mutation flips the active map itself) so
  // the cache's optimistic patch and the server write stay identical.
  const resolved = new Map<string, Todo>();
  return mutation(
    async ({ todo }: { todo: Todo }) => {
      const target = resolved.get(todo._id) ?? freshestCachedTodo(todo);
      resolved.delete(todo._id);
      return audited.run(target);
    },
    {
      key: 'todo:time-tracking',
      optimistic: ({ todo }: { todo: Todo }, ctx) => {
        const fresh = freshestCachedTodo(todo);
        const toggled = applyTimeTrackingToggle(fresh);
        resolved.set(todo._id, fresh);
        patchTodoInRanges(ctx, todo._id, (current) => ({ ...current, ...toggled }));
        const tracking = hasRunningTracker(toggled);
        ctx.update<string[]>(activeIdsKey(), (previous) => {
          const current = previous ?? [];
          if (tracking) {
            return current.includes(todo._id) ? current : [...current, todo._id];
          }
          return current.filter((id) => id !== todo._id);
        });
      },
    },
  );
}
