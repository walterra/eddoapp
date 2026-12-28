/**
 * Todo mutation hooks built on ordito mutations.
 *
 * Optimistic writes patch the range, activity-window, and active-tracking
 * resource caches (rollback is automatic on failure); invalidation flows
 * through the ["todos"] resource prefix. Mutations expose the
 * react-query-shaped surface via useReactMutation so callers are unchanged.
 */

import { invalidateResources, mutation, type Mutation } from '@orditojs/core';
import { useMemo } from 'react';

import type { NewTodo, Todo } from '@eddo/core-shared';
import { getRepeatTodo } from '@eddo/core-shared';

import { createTodo, deleteTodo, updateTodo } from '../api/http';
import {
  patchActiveIdsForTodo,
  patchActivityInRanges,
  patchTodoInRanges,
  removeTodoFromCachedTodos,
} from '../ordito/todo_resources';
import { type ReactMutationCompat, useReactMutation } from './use_mutation_compat';
import { recentMutations } from './use_recent_mutations';

// Re-export for backward compatibility
export { recentMutations } from './use_recent_mutations';

/** Optimistic-write context surface (ordito's OptimisticContext, structurally). */
export interface OptimisticWriter {
  update<T>(key: string, patcher: (previous: T | undefined) => T | undefined): void;
}

/** Persists a repeat successor todo after completing a repeating todo. */
async function persistRepeatTodo(todo: Todo): Promise<void> {
  if (typeof todo.repeat === 'number' && todo.completed) {
    await createTodo(getRepeatTodo(todo));
  }
}

/** Optimistically patches an updated todo into every cached surface. */
function applyOptimisticUpdate(todo: Todo, ctx: OptimisticWriter): void {
  patchTodoInRanges(ctx, todo._id, (current) => ({ ...current, ...todo }));
  patchActivityInRanges(ctx, todo);
  patchActiveIdsForTodo(ctx, todo);
}

/**
 * Ordito mutation persisting a todo edit with optimistic cache updates.
 * Rollback on failure is handled by ordito.
 */
export function optimisticUpdateTodoMutation(): Mutation<Todo, Todo> {
  return mutation(async (updatedTodo: Todo) => updateTodo(updatedTodo._id, updatedTodo), {
    key: 'todo:optimistic-update',
    optimistic: (updatedTodo, ctx) => {
      recentMutations.add(updatedTodo._id);
      applyOptimisticUpdate(updatedTodo, ctx);
    },
  });
}

/**
 * Ordito mutation creating a todo; tracks and invalidates on success.
 */
export function createTodoMutationPort(): Mutation<NewTodo, Todo> {
  return mutation(
    async (newTodo: NewTodo) => {
      const savedTodo = await createTodo(newTodo);
      recentMutations.add(savedTodo._id);
      invalidateResources(['todos']);
      return savedTodo;
    },
    { key: 'todo:create' },
  );
}

/**
 * Ordito mutation deleting a todo with optimistic removal from every
 * cached surface; ordito rolls back and revalidates on failure.
 */
export function deleteTodoMutationPort(): Mutation<Todo, void> {
  return mutation(
    async (todo: Todo) => {
      await deleteTodo(todo._id);
    },
    {
      key: 'todo:delete-tracked',
      optimistic: (todo, ctx) => {
        recentMutations.add(todo._id);
        removeTodoFromCachedTodos(ctx, todo._id);
      },
    },
  );
}

/**
 * Ordito mutation saving a todo with repeat handling. Does NOT use
 * optimistic updates - invalidates after save instead, ensuring correct
 * behavior when due date or other filter-affecting fields change.
 */
export function saveTodoMutationPort(): Mutation<{ todo: Todo; originalTodo: Todo }, Todo> {
  return mutation(
    async ({ todo, originalTodo }) => {
      const result = await updateTodo(todo._id, todo);

      // Handle repeat todos when completion state changes
      if (
        typeof todo.repeat === 'number' &&
        todo.completed &&
        originalTodo.completed !== todo.completed
      ) {
        await createTodo(getRepeatTodo(todo));
      }

      recentMutations.add(result._id);
      invalidateResources(['todos']);
      return result;
    },
    { key: 'todo:save' },
  );
}

/**
 * Mutation hook for updating todos with optimistic updates.
 * Updates the cache immediately, then persists to the server.
 * Rolls back on error.
 */
export function useTodoMutation(): ReactMutationCompat<Todo, Todo> {
  const source = useMemo(() => optimisticUpdateTodoMutation(), []);
  return useReactMutation<Todo, Todo>(source);
}

/**
 * Mutation hook for creating a new todo.
 * @return mutation with isPending, isError, error states
 */
export function useCreateTodoMutation(): ReactMutationCompat<NewTodo, Todo> {
  const source = useMemo(() => createTodoMutationPort(), []);
  return useReactMutation<NewTodo, Todo>(source);
}

/**
 * Mutation hook for deleting a todo.
 * @return mutation with isPending, isError, error states
 */
export function useDeleteTodoMutation(): ReactMutationCompat<Todo, void> {
  const source = useMemo(() => deleteTodoMutationPort(), []);
  return useReactMutation<Todo, void>(source);
}

/**
 * Mutation hook for saving/updating a todo with repeat handling.
 * Does NOT use optimistic updates - invalidates queries after save instead.
 * @return mutation with isPending, isError, error states
 */
export function useSaveTodoMutation(): ReactMutationCompat<
  { todo: Todo; originalTodo: Todo },
  Todo
> {
  const source = useMemo(() => saveTodoMutationPort(), []);
  return useReactMutation<{ todo: Todo; originalTodo: Todo }, Todo>(source);
}

/**
 * Mutation hook for toggling todo completion with optimistic updates.
 */
export function useToggleCompletionMutation(): ReactMutationCompat<Todo, Todo> {
  const updateSource = useMemo(() => optimisticUpdateTodoMutation(), []);
  const toggleSource = useMemo(
    () =>
      mutation(
        async (todo: Todo) => {
          const updatedTodo = {
            ...todo,
            completed: todo.completed === null ? new Date().toISOString() : null,
          };

          const result = await updateSource.run(updatedTodo);
          await persistRepeatTodo(updatedTodo);

          return result;
        },
        { key: 'todo:toggle-completion' },
      ),
    [updateSource],
  );
  return useReactMutation<Todo, Todo>(toggleSource);
}

/**
 * Mutation hook for toggling time tracking with optimistic updates.
 */
export function useToggleTimeTrackingMutation(): ReactMutationCompat<Todo, Todo> {
  const updateSource = useMemo(() => optimisticUpdateTodoMutation(), []);
  const toggleSource = useMemo(
    () =>
      mutation(
        async (todo: Todo) => {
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
          return updateSource.run(updatedTodo);
        },
        { key: 'todo:toggle-time-tracking' },
      ),
    [updateSource],
  );
  return useReactMutation<Todo, Todo>(toggleSource);
}
