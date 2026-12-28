/**
 * Keyed resource for subtask children of the visible todos.
 *
 * The React table fetches children of every filtered parent in one
 * request (GET /api/todos/children?parents=...) to avoid N+1 queries;
 * this module mirrors that with a keyed ordito resource so the changes
 * bridge revalidates subtask counts on every server change.
 */

import { resource, resourceKey, type Resource } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { apiRequest, type TodoRangeResponse } from '../../../api/http';

/** Completed/total counts of one parent's children. */
export interface SubtaskCount {
  readonly total: number;
  readonly completed: number;
}

/** Serialized resource key for a children batch. */
export function childrenKey(parentIds: readonly string[]): string {
  return resourceKey('todos', 'children', [...parentIds].sort().join(','));
}

/**
 * Fetches direct children of the given parent ids as a keyed resource.
 *
 * @param parentIds parent todo ids; an empty list yields an empty batch
 * @return resource resolving the combined children list
 */
export function childTodosResource(parentIds: readonly string[]): Resource<Todo[]> {
  return resource<Todo[]>(
    async (signal) => {
      if (parentIds.length === 0) return [];
      const query = `parents=${encodeURIComponent(parentIds.join(','))}`;
      const response = await apiRequest<TodoRangeResponse>(`/api/todos/children?${query}`, {
        signal,
      });
      return response.todos;
    },
    { key: childrenKey(parentIds) },
  );
}

/**
 * Counts completed and total children per parent id.
 *
 * @param children children todos with parentId set
 * @return map of parentId -> counts
 */
export function countSubtasks(children: readonly Todo[]): Map<string, SubtaskCount> {
  const counts = new Map<string, { total: number; completed: number }>();
  for (const child of children) {
    if (!child.parentId) continue;
    const existing = counts.get(child.parentId) ?? { completed: 0, total: 0 };
    existing.total += 1;
    if (child.completed !== null) existing.completed += 1;
    counts.set(child.parentId, existing);
  }
  return counts as Map<string, SubtaskCount>;
}
