/**
 * Mutation hook for bulk updating multiple todos via the server bulk
 * endpoint, built on an ordito mutation with optimistic cache writes.
 */

import { invalidateResources, mutation, type Mutation } from '@orditojs/core';
import { useMemo } from 'react';

import type { Todo } from '@eddo/core-shared';

import { bulkUpdateTodos, type BulkUpdateResponse } from '../api/http';
import { patchTodoInRanges } from '../ordito/todo_resources';
import { useReactMutation, type ReactMutationCompat } from './use_mutation_compat';
import { recentMutations } from './use_recent_mutations';

/** Result of a bulk update: successful todos and per-todo failures. */
export interface BulkUpdateResult {
  updated: Todo[];
  failed: Array<{ id: string; error: Error }>;
}

/** Maps the server bulk response to Error objects per failed todo. */
function mapBulkResponse(response: BulkUpdateResponse): BulkUpdateResult {
  return {
    updated: response.updated,
    failed: response.failed.map(({ id, error }) => ({ id, error: new Error(error) })),
  };
}

/**
 * Ordito mutation for bulk updates: tracks every todo, patches cached
 * ranges optimistically, invalidates the ["todos"] prefix on success.
 *
 * @return mutation whose run(todos) bulk-updates with rollback on error
 */
export function bulkTodoMutationPort(): Mutation<Todo[], BulkUpdateResult> {
  return mutation(
    async (todos: Todo[]) => {
      const response = await bulkUpdateTodos(todos);
      invalidateResources(['todos']);
      return mapBulkResponse(response);
    },
    {
      key: 'todo:bulk-update',
      optimistic: (todos, ctx) => {
        for (const todo of todos) {
          recentMutations.add(todo._id);
          patchTodoInRanges(ctx, todo._id, (current) => ({ ...current, ...todo }));
        }
      },
    },
  );
}

/**
 * Mutation hook for updating multiple todos at once.
 * Uses optimistic updates and rolls back on error.
 */
export function useBulkTodoMutation(): ReactMutationCompat<Todo[], BulkUpdateResult> {
  const source = useMemo(() => bulkTodoMutationPort(), []);
  return useReactMutation<Todo[], BulkUpdateResult>(source);
}
