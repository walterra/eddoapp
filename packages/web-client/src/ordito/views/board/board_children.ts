/**
 * Children (subtask) helpers for the ordito board view.
 *
 * Mirrors use_parent_child.ts: the server exposes GET /api/todos/children for
 * a batch of parent ids. One keyed resource over the visible todos provides
 * the per-parent counts (mirroring useSubtaskCountsForParents), and a keyed
 * per-parent resource backs the popover opened from a card's indicator
 * (mirroring useChildTodos, sorted by title).
 */

import { resource, type Resource } from '@orditojs/core';

import { type Todo } from '@eddo/core-shared';

import { fetchChildTodos } from '../../../api/http';
import { orditoKey } from '../../todo_resources';

/** Subtask counts for one parent todo. */
export interface SubtaskCount {
  /** Number of children. */
  readonly total: number;
  /** Number of completed children. */
  readonly completed: number;
}

/** Mutable accumulator shape used while counting. */
interface MutableCount {
  total: number;
  completed: number;
}

/** Count rendered when a parent has no children. */
export const EMPTY_SUBTASK_COUNT: SubtaskCount = { total: 0, completed: 0 };

/**
 * Counts completed and total children per parent id.
 *
 * @param children child todos from the children endpoint
 * @return parent id to counts
 */
export function countSubtasks(children: readonly Todo[]): Map<string, SubtaskCount> {
  const counts = new Map<string, MutableCount>();
  for (const child of children) {
    if (!child.parentId) continue;
    const existing = counts.get(child.parentId) ?? { completed: 0, total: 0 };
    existing.total += 1;
    if (child.completed !== null) existing.completed += 1;
    counts.set(child.parentId, existing);
  }
  return new Map<string, SubtaskCount>(counts);
}

/**
 * Fetches one parent's children as a keyed resource, sorted by title.
 *
 * @param parentId the parent todo id
 * @return keyed resource of child todos
 */
export function childrenResource(parentId: string): Resource<Todo[]> {
  return resource<Todo[]>(
    async () => (await fetchChildTodos([parentId])).sort((a, b) => a.title.localeCompare(b.title)),
    { key: orditoKey('todos', 'children', parentId) },
  );
}

/**
 * Fetches subtask counts for a batch of parent ids as a keyed resource.
 *
 * @param parentIds ids of the todos currently visible on the board
 * @return keyed resource of parent id to counts
 */
export function subtaskCountsResource(
  parentIds: readonly string[],
): Resource<Map<string, SubtaskCount>> {
  const ids = [...new Set(parentIds)].sort();
  return resource<Map<string, SubtaskCount>>(
    async () => countSubtasks(await fetchChildTodos(ids)),
    { key: orditoKey('todos', 'subtask-counts', ids.join(',')) },
  );
}
