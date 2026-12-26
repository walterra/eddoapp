/**
 * Mutation hook for bulk updating multiple todos via the server bulk endpoint.
 */
import type { Todo } from '@eddo/core-shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { bulkUpdateTodos, type BulkUpdateResponse } from '../api/http';
import { recentMutations } from './use_recent_mutations';
import {
  rollbackCache,
  snapshotCacheState,
  updateTodosCache,
  type UpdateTodoContext,
} from './use_todo_mutations_helpers';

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
 * Mutation hook for updating multiple todos at once.
 * Uses optimistic updates and rolls back on error.
 */
export function useBulkTodoMutation() {
  const queryClient = useQueryClient();

  return useMutation<BulkUpdateResult, Error, Todo[], UpdateTodoContext>({
    mutationFn: async (todos: Todo[]) => {
      const response = await bulkUpdateTodos(todos);
      return mapBulkResponse(response);
    },

    onMutate: async (todos) => {
      // Track all mutations
      for (const todo of todos) {
        recentMutations.add(todo._id);
      }

      await queryClient.cancelQueries({ queryKey: ['todos'] });

      const context = snapshotCacheState(queryClient);

      // Optimistically update all todos
      for (const todo of todos) {
        updateTodosCache(queryClient, todo);
      }

      return context;
    },

    onError: (_err, _todos, context) => {
      if (context) {
        rollbackCache(queryClient, context);
      }
    },

    onSuccess: () => {
      // Invalidate to ensure consistency after bulk update
      queryClient.invalidateQueries({ queryKey: ['todos'] });
    },
  });
}
