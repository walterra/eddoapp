/**
 * Audited todo mutations - wraps standard mutations with audit logging and telemetry.
 * Use these instead of the base mutations to automatically log all changes.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { Activity, NewTodo, Todo } from '@eddo/core-shared';
import { getRepeatTodo } from '@eddo/core-shared';

import { createTodo, deleteTodo, updateTodo } from '../api/http';
import { withSpan } from '../telemetry';
import { useAuditLog, type AuditAction } from './use_audit_log';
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

/** Applies the optimistic todo cache update and returns the rollback context. */
async function applyOptimisticUpdate(
  queryClient: ReturnType<typeof useQueryClient>,
  todo: Todo,
): Promise<UpdateTodoContext> {
  recentMutations.add(todo._id);
  await queryClient.cancelQueries({ queryKey: ['todos'] });
  await queryClient.cancelQueries({ queryKey: ['activities'] });

  const context = snapshotCacheState(queryClient);
  updateTodosCache(queryClient, todo);
  updateActivitiesCache(queryClient, todo);
  updateTimeTrackingCache(queryClient, todo);

  return context;
}

/** Optimistically removes a todo from todos, activities and time-tracking caches. */
function removeTodoFromCaches(queryClient: ReturnType<typeof useQueryClient>, todo: Todo): void {
  queryClient.setQueriesData<Todo[]>({ queryKey: ['todos', 'byDueDate'] }, (old) => {
    if (!old) return old;
    return old.filter((t) => t._id !== todo._id);
  });

  queryClient.setQueriesData<Activity[]>({ queryKey: ['activities', 'byActive'] }, (old) => {
    if (!old) return old;
    return old.filter((a) => a.id !== todo._id);
  });

  queryClient.setQueryData<string[]>(['todos', 'byTimeTrackingActive'], (old) => {
    if (!old) return old;
    return old.filter((id) => id !== todo._id);
  });
}

/** Resolves the audit action for a completion-state change. */
function getCompletionAction(original: Todo, saved: Todo): AuditAction {
  if (original.completed === null && saved.completed !== null) {
    return 'complete';
  }
  if (original.completed !== null && saved.completed === null) {
    return 'uncomplete';
  }
  return 'update';
}

/**
 * Audited mutation hook for updating todos with optimistic updates.
 * Logs 'update' action after successful save.
 */
export function useAuditedTodoMutation() {
  const queryClient = useQueryClient();
  const { logAudit } = useAuditLog();

  return useMutation<Todo, Error, { todo: Todo; originalTodo: Todo }, UpdateTodoContext>({
    mutationFn: async ({ todo }) => {
      return withSpan('todo.update', { 'todo.id': todo._id, 'todo.title': todo.title }, async () =>
        updateTodo(todo._id, todo),
      );
    },

    onMutate: async ({ todo }) => applyOptimisticUpdate(queryClient, todo),

    onError: (_err, _vars, context) => {
      if (context) rollbackCache(queryClient, context);
    },

    onSuccess: async (savedTodo, { originalTodo }) => {
      await logAudit({
        action: getCompletionAction(originalTodo, savedTodo),
        entityId: savedTodo._id,
        before: originalTodo,
        after: savedTodo,
      });
    },
  });
}

/**
 * Audited mutation hook for creating a new todo.
 * Logs 'create' action after successful save.
 */
export function useAuditedCreateTodoMutation() {
  const queryClient = useQueryClient();
  const { logAudit } = useAuditLog();

  return useMutation<Todo, Error, NewTodo>({
    mutationFn: async (newTodo: NewTodo) => {
      return withSpan('todo.create', { 'todo.title': newTodo.title }, async () =>
        createTodo(newTodo),
      );
    },

    onSuccess: async (savedTodo) => {
      recentMutations.add(savedTodo._id);
      queryClient.invalidateQueries({ queryKey: ['todos'] });

      await logAudit({
        action: 'create',
        entityId: savedTodo._id,
        after: savedTodo,
      });
    },
  });
}

/**
 * Audited mutation hook for deleting a todo.
 * Logs 'delete' action after successful deletion.
 */
export function useAuditedDeleteTodoMutation() {
  const queryClient = useQueryClient();
  const { logAudit } = useAuditLog();

  return useMutation<Todo, Error, Todo>({
    mutationFn: async (todo: Todo) => {
      return withSpan(
        'todo.delete',
        { 'todo.id': todo._id, 'todo.title': todo.title },
        async () => {
          await deleteTodo(todo._id);
          return todo; // Return the deleted todo for audit logging
        },
      );
    },

    onMutate: async (todo) => {
      recentMutations.add(todo._id);
      await queryClient.cancelQueries({ queryKey: ['todos'] });
      await queryClient.cancelQueries({ queryKey: ['activities'] });
      removeTodoFromCaches(queryClient, todo);
    },

    onError: () => {
      queryClient.invalidateQueries({ queryKey: ['todos'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });
    },

    onSuccess: async (deletedTodo) => {
      await logAudit({
        action: 'delete',
        entityId: deletedTodo._id,
        before: deletedTodo,
      });
    },
  });
}

/**
 * Audited mutation hook for saving/updating a todo with repeat handling.
 * Logs appropriate action after successful save.
 */
export function useAuditedSaveTodoMutation() {
  const queryClient = useQueryClient();
  const { logAudit } = useAuditLog();

  return useMutation<Todo, Error, { todo: Todo; originalTodo: Todo }, UpdateTodoContext>({
    mutationFn: async ({ todo, originalTodo }) => {
      return withSpan('todo.save', { 'todo.id': todo._id, 'todo.title': todo.title }, async () => {
        const result = await updateTodo(todo._id, todo);

        if (
          typeof todo.repeat === 'number' &&
          todo.completed &&
          originalTodo.completed !== todo.completed
        ) {
          await createTodo(getRepeatTodo(todo));
        }
        return result;
      });
    },

    onMutate: ({ todo }) => applyOptimisticUpdate(queryClient, todo),
    onError: (_err, _vars, context) => {
      if (context) rollbackCache(queryClient, context);
    },

    onSuccess: async (savedTodo, { originalTodo }) => {
      recentMutations.add(savedTodo._id);
      queryClient.invalidateQueries({ queryKey: ['todos'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });

      await logAudit({
        action: getCompletionAction(originalTodo, savedTodo),
        entityId: savedTodo._id,
        before: originalTodo,
        after: savedTodo,
      });
    },
  });
}

/**
 * Audited mutation hook for toggling todo completion.
 * Logs 'complete' or 'uncomplete' action.
 */
export function useAuditedToggleCompletionMutation() {
  const queryClient = useQueryClient();
  const auditedMutation = useAuditedTodoMutation();

  return useMutation<Todo, Error, Todo>({
    mutationFn: async (todo: Todo) => {
      const action = todo.completed === null ? 'complete' : 'uncomplete';
      return withSpan(
        `todo.${action}`,
        { 'todo.id': todo._id, 'todo.title': todo.title },
        async () => {
          const updatedTodo = {
            ...todo,
            completed: todo.completed === null ? new Date().toISOString() : null,
          };

          const result = await auditedMutation.mutateAsync({
            todo: updatedTodo,
            originalTodo: todo,
          });

          await persistRepeatTodo(updatedTodo);

          return result;
        },
      );
    },

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['todos'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}

/**
 * Audited mutation hook for toggling time tracking.
 * Logs 'time_tracking_start' or 'time_tracking_stop' action.
 */
export function useAuditedToggleTimeTrackingMutation() {
  const queryClient = useQueryClient();
  const { logAudit } = useAuditLog();

  return useMutation<Todo, Error, Todo>({
    mutationFn: async (todo: Todo) => {
      // Determine action first for span name
      const isStarting =
        Object.keys(todo.active).length === 0 ||
        Object.values(todo.active).every((d) => d !== null);
      const spanName = isStarting ? 'todo.time_tracking.start' : 'todo.time_tracking.stop';

      return withSpan(spanName, { 'todo.id': todo._id, 'todo.title': todo.title }, async () => {
        const updatedActive = { ...todo.active };
        let action: AuditAction;

        if (isStarting) {
          // Start tracking
          updatedActive[new Date().toISOString()] = null;
          action = 'time_tracking_start';
        } else {
          // Stop tracking
          const activeEntry = Object.entries(updatedActive).find((d) => d[1] === null);
          if (activeEntry) {
            updatedActive[activeEntry[0]] = new Date().toISOString();
          }
          action = 'time_tracking_stop';
        }

        const updatedTodo = { ...todo, active: updatedActive };
        const result = await updateTodo(todo._id, updatedTodo);

        // Log audit with the action we determined
        await logAudit({
          action,
          entityId: result._id,
          before: todo,
          after: result,
        });

        return result;
      });
    },

    onMutate: async (todo) => {
      recentMutations.add(todo._id);
      await queryClient.cancelQueries({ queryKey: ['todos'] });
      await queryClient.cancelQueries({ queryKey: ['activities'] });
    },

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['todos'] });
      queryClient.invalidateQueries({ queryKey: ['activities'] });
    },
  });
}
