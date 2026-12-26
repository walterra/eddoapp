import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { Activity, NewTodo, Todo } from '@eddo/core-shared';
import { getRepeatTodo } from '@eddo/core-shared';

import { createTodo, deleteTodo, updateTodo } from '../api/http';
import { recentMutations } from './use_recent_mutations';
import {
  rollbackCache,
  snapshotCacheState,
  updateActivitiesCache,
  updateTimeTrackingCache,
  updateTodosCache,
  type UpdateTodoContext,
} from './use_todo_mutations_helpers';

// Re-export for backward compatibility
export { recentMutations } from './use_recent_mutations';

/** Persists a repeat successor todo after completing a repeating todo. */
async function persistRepeatTodo(todo: Todo): Promise<void> {
  if (typeof todo.repeat === 'number' && todo.completed) {
    await createTodo(getRepeatTodo(todo));
  }
}

/**
 * Mutation hook for updating todos with optimistic updates.
 * Updates the cache immediately, then persists to the server.
 * Rolls back on error.
 */
export function useTodoMutation() {
  const queryClient = useQueryClient();

  return useMutation<Todo, Error, Todo, UpdateTodoContext>({
    mutationFn: async (updatedTodo: Todo) => updateTodo(updatedTodo._id, updatedTodo),

    onMutate: async (updatedTodo) => {
      recentMutations.add(updatedTodo._id);

      await queryClient.cancelQueries({ queryKey: ['todos'] });
      await queryClient.cancelQueries({ queryKey: ['activities'] });

      const context = snapshotCacheState(queryClient);

      updateTodosCache(queryClient, updatedTodo);
      updateActivitiesCache(queryClient, updatedTodo);
      updateTimeTrackingCache(queryClient, updatedTodo);

      return context;
    },

    onError: (_err, _updatedTodo, context) => {
      if (context) {
        rollbackCache(queryClient, context);
      }
    },

    // Don't invalidate on settled - optimistic update is sufficient
    // The changes stream will handle sync from other sources
  });
}

/**
 * Mutation hook for creating a new todo.
 * @returns Mutation with isPending, isError, error states
 */
export function useCreateTodoMutation() {
  const queryClient = useQueryClient();

  return useMutation<Todo, Error, NewTodo>({
    mutationFn: async (newTodo: NewTodo) => createTodo(newTodo),
    onSuccess: (savedTodo) => {
      // Track mutation to skip redundant invalidation from the changes stream
      recentMutations.add(savedTodo._id);

      // Invalidate todos queries to refetch with new todo
      queryClient.invalidateQueries({ queryKey: ['todos'] });
    },
  });
}

/**
 * Mutation hook for deleting a todo.
 * @returns Mutation with isPending, isError, error states
 */
export function useDeleteTodoMutation() {
  const queryClient = useQueryClient();

  return useMutation<void, Error, Todo>({
    mutationFn: async (todo: Todo) => {
      await deleteTodo(todo._id);
    },
    onMutate: async (todo) => {
      // Track mutation to skip redundant invalidation
      recentMutations.add(todo._id);

      // Cancel outgoing refetches
      await queryClient.cancelQueries({ queryKey: ['todos'] });
      await queryClient.cancelQueries({ queryKey: ['activities'] });

      // Optimistically remove from todos cache
      queryClient.setQueriesData<Todo[]>({ queryKey: ['todos', 'byDueDate'] }, (old) => {
        if (!old) return old;
        return old.filter((t) => t._id !== todo._id);
      });

      // Optimistically remove from activities cache
      queryClient.setQueriesData<Activity[]>({ queryKey: ['activities', 'byActive'] }, (old) => {
        if (!old) return old;
        return old.filter((a) => a.id !== todo._id);
      });

      // Optimistically remove from time tracking
      queryClient.setQueryData<string[]>(['todos', 'byTimeTrackingActive'], (old) => {
        if (!old) return old;
        return old.filter((id) => id !== todo._id);
      });
    },
    onError: () => {
      // Refetch on error to restore correct state
      queryClient.invalidateQueries({ queryKey: ['todos'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}

/**
 * Mutation hook for saving/updating a todo with repeat handling.
 * Does NOT use optimistic updates - invalidates queries after save instead.
 * This ensures correct behavior when due date or other filter-affecting fields change.
 * @returns Mutation with isPending, isError, error states
 */
export function useSaveTodoMutation() {
  const queryClient = useQueryClient();

  return useMutation<Todo, Error, { todo: Todo; originalTodo: Todo }>({
    mutationFn: async ({ todo, originalTodo }) => {
      const result = await updateTodo(todo._id, todo);

      // Handle repeat todos when completion state changes
      if (
        typeof todo.repeat === 'number' &&
        todo.completed &&
        originalTodo.completed !== todo.completed
      ) {
        await createTodo(getRepeatTodo(todo));
      }

      return result;
    },
    onSuccess: (savedTodo) => {
      // Track mutation to skip redundant invalidation from the changes stream
      recentMutations.add(savedTodo._id);

      // Invalidate all todo queries to ensure consistent state
      // This handles due date changes, context changes, and any other field updates
      queryClient.invalidateQueries({ queryKey: ['todos'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}

/**
 * Mutation hook for toggling todo completion with optimistic updates.
 */
export function useToggleCompletionMutation() {
  const todoMutation = useTodoMutation();

  return useMutation<Todo, Error, Todo>({
    mutationFn: async (todo: Todo) => {
      const updatedTodo = {
        ...todo,
        completed: todo.completed === null ? new Date().toISOString() : null,
      };

      const result = await todoMutation.mutateAsync(updatedTodo);
      await persistRepeatTodo(updatedTodo);

      return result;
    },
  });
}

/**
 * Mutation hook for toggling time tracking with optimistic updates.
 */
export function useToggleTimeTrackingMutation() {
  const todoMutation = useTodoMutation();

  return useMutation<Todo, Error, Todo>({
    mutationFn: async (todo: Todo) => {
      const updatedActive = { ...todo.active };

      if (
        Object.keys(updatedActive).length === 0 ||
        Object.values(updatedActive).every((d) => d !== null)
      ) {
        // Start tracking
        updatedActive[new Date().toISOString()] = null;
      } else {
        // Stop tracking
        const activeEntry = Object.entries(updatedActive).find((d) => d[1] === null);
        if (activeEntry) {
          updatedActive[activeEntry[0]] = new Date().toISOString();
        }
      }

      const updatedTodo = { ...todo, active: updatedActive };
      return todoMutation.mutateAsync(updatedTodo);
    },
  });
}
