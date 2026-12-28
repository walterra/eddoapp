/**
 * Time-tracking start/stop mutation for the ordito board view.
 *
 * Mirrors useToggleTimeTrackingMutation from src/hooks/use_todo_mutations.ts:
 * start adds a `{ ISO-timestamp: null }` entry to the todo's active map,
 * stop stamps the running (null-ended) entry with the completion timestamp.
 * The mutation is built on the shared updateTodoMutation (PUT with optimistic
 * range patch and rollback) and additionally patches the active-ids resource
 * so the card timer flips before the server answers.
 */

import { mutation, type Mutation } from '@orditojs/core';

import { type Todo } from '@eddo/core-shared';

import { activeIdsKey, updateTodoMutation } from '../../todo_resources';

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
 * Optimistic time-tracking toggle mutation.
 *
 * @return mutation whose run({ todo }) starts/stops tracking with cache rollback on error
 */
export function toggleTimeTrackingMutation(): Mutation<{ todo: Todo }, Todo> {
  const update = updateTodoMutation();
  return mutation(async ({ todo }: { todo: Todo }) => update.run(applyTimeTrackingToggle(todo)), {
    key: 'todo:time-tracking',
    optimistic: ({ todo }: { todo: Todo }, ctx) => {
      const tracking = hasRunningTracker(applyTimeTrackingToggle(todo));
      ctx.update<string[]>(activeIdsKey(), (previous) => {
        const current = previous ?? [];
        if (tracking) {
          return current.includes(todo._id) ? current : [...current, todo._id];
        }
        return current.filter((id) => id !== todo._id);
      });
    },
  });
}
