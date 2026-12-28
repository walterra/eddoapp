/**
 * Audited todo mutations - wraps the standard todo mutations with audit
 * logging and telemetry. Use these instead of the base mutations to
 * automatically log all changes.
 *
 * Built on ordito mutations (optimistic writes with automatic rollback) and
 * the useReactMutation compat surface; the audit log write happens inside
 * each mutation run after the server accepts the change.
 */

import { invalidateResources, mutation, type Mutation } from '@orditojs/core';
import { useMemo, useRef } from 'react';

import type { NewTodo, Todo } from '@eddo/core-shared';
import { getRepeatTodo } from '@eddo/core-shared';

import { createTodo, deleteTodo, updateTodo } from '../api/http';
import {
  patchActiveIdsForTodo,
  patchActivityInRanges,
  patchTodoInRanges,
  removeTodoFromCachedTodos,
} from '../ordito/todo_resources';
import { withSpan } from '../telemetry';
import { useAuditLog, type AuditAction } from './use_audit_log';
import { useReactMutation, type ReactMutationCompat } from './use_mutation_compat';
import { recentMutations } from './use_recent_mutations';
import type { OptimisticWriter } from './use_todo_mutations';

// Re-export for backward compatibility
export { recentMutations } from './use_recent_mutations';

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

/** Audit-logging surface the mutation ports call after server settles. */
export interface AuditLogger {
  logAudit: (options: Parameters<ReturnType<typeof useAuditLog>['logAudit']>[0]) => Promise<void>;
}

/**
 * Ordito mutation for updates with optimistic writes and audit logging.
 *
 * @param auditRef ref holding the current logAudit callback
 * @return mutation whose run({todo, originalTodo}) persists and audits
 */
export function auditedUpdateTodoMutation(auditRef: {
  current: AuditLogger['logAudit'];
}): Mutation<{ todo: Todo; originalTodo: Todo }, Todo> {
  return mutation(
    async ({ todo, originalTodo }) => {
      const savedTodo = await withSpan(
        'todo.update',
        { 'todo.id': todo._id, 'todo.title': todo.title },
        async () => updateTodo(todo._id, todo),
      );

      await auditRef.current({
        action: getCompletionAction(originalTodo, savedTodo),
        entityId: savedTodo._id,
        before: originalTodo,
        after: savedTodo,
      });

      return savedTodo;
    },
    {
      key: 'todo:audited-update',
      optimistic: ({ todo }, ctx) => {
        recentMutations.add(todo._id);
        applyOptimisticUpdate(todo, ctx);
      },
    },
  );
}

/**
 * Ordito mutation for creates with audit logging.
 *
 * @param auditRef ref holding the current logAudit callback
 * @return mutation whose run(newTodo) persists, invalidates, and audits
 */
export function auditedCreateTodoMutation(auditRef: {
  current: AuditLogger['logAudit'];
}): Mutation<NewTodo, Todo> {
  return mutation(
    async (newTodo: NewTodo) => {
      const savedTodo = await withSpan('todo.create', { 'todo.title': newTodo.title }, async () =>
        createTodo(newTodo),
      );

      recentMutations.add(savedTodo._id);
      invalidateResources(['todos']);

      await auditRef.current({
        action: 'create',
        entityId: savedTodo._id,
        after: savedTodo,
      });

      return savedTodo;
    },
    { key: 'todo:audited-create' },
  );
}

/**
 * Ordito mutation for deletes with optimistic removal and audit logging.
 *
 * @param auditRef ref holding the current logAudit callback
 * @return mutation whose run(todo) deletes and audits
 */
export function auditedDeleteTodoMutation(auditRef: {
  current: AuditLogger['logAudit'];
}): Mutation<Todo, Todo> {
  return mutation(
    async (todo: Todo) => {
      await withSpan('todo.delete', { 'todo.id': todo._id, 'todo.title': todo.title }, async () => {
        await deleteTodo(todo._id);
        return todo; // Return the deleted todo for audit logging
      });

      await auditRef.current({
        action: 'delete',
        entityId: todo._id,
        before: todo,
      });

      return todo;
    },
    {
      key: 'todo:audited-delete',
      optimistic: (todo, ctx) => {
        recentMutations.add(todo._id);
        removeTodoFromCachedTodos(ctx, todo._id);
      },
    },
  );
}

/**
 * Ordito mutation for saves with repeat handling and audit logging.
 *
 * @param auditRef ref holding the current logAudit callback
 * @return mutation whose run({todo, originalTodo}) persists, invalidates, and audits
 */
export function auditedSaveTodoMutation(auditRef: {
  current: AuditLogger['logAudit'];
}): Mutation<{ todo: Todo; originalTodo: Todo }, Todo> {
  return mutation(
    async ({ todo, originalTodo }) => {
      const result = await withSpan(
        'todo.save',
        { 'todo.id': todo._id, 'todo.title': todo.title },
        async () => {
          const saved = await updateTodo(todo._id, todo);

          if (
            typeof todo.repeat === 'number' &&
            todo.completed &&
            originalTodo.completed !== todo.completed
          ) {
            await createTodo(getRepeatTodo(todo));
          }
          return saved;
        },
      );

      recentMutations.add(result._id);
      invalidateResources(['todos']);

      await auditRef.current({
        action: getCompletionAction(originalTodo, result),
        entityId: result._id,
        before: originalTodo,
        after: result,
      });

      return result;
    },
    { key: 'todo:audited-save' },
  );
}

/**
 * Ordito mutation for time-tracking toggles with audit logging.
 *
 * @param auditRef ref holding the current logAudit callback
 * @return mutation whose run(todo) flips tracking and audits
 */
export function auditedToggleTimeTrackingMutation(auditRef: {
  current: AuditLogger['logAudit'];
}): Mutation<Todo, Todo> {
  return mutation(
    async (todo: Todo) => {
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
        await auditRef.current({
          action,
          entityId: result._id,
          before: todo,
          after: result,
        });

        return result;
      });
    },
    { key: 'todo:audited-toggle-time-tracking' },
  );
}

/** Wires the current logAudit callback into a stable ref. */
function useAuditRef(): { current: AuditLogger['logAudit'] } {
  const { logAudit } = useAuditLog();
  const auditRef = useRef<AuditLogger['logAudit']>(logAudit);
  auditRef.current = logAudit;
  return auditRef;
}

/**
 * Audited mutation hook for updating todos with optimistic updates.
 * Logs 'update' action after successful save.
 */
export function useAuditedTodoMutation(): ReactMutationCompat<
  { todo: Todo; originalTodo: Todo },
  Todo
> {
  const auditRef = useAuditRef();
  const source = useMemo(() => auditedUpdateTodoMutation(auditRef), [auditRef]);
  return useReactMutation<{ todo: Todo; originalTodo: Todo }, Todo>(source);
}

/**
 * Audited mutation hook for creating a new todo.
 * Logs 'create' action after successful save.
 */
export function useAuditedCreateTodoMutation(): ReactMutationCompat<NewTodo, Todo> {
  const auditRef = useAuditRef();
  const source = useMemo(() => auditedCreateTodoMutation(auditRef), [auditRef]);
  return useReactMutation<NewTodo, Todo>(source);
}

/**
 * Audited mutation hook for deleting a todo.
 * Logs 'delete' action after successful deletion.
 */
export function useAuditedDeleteTodoMutation(): ReactMutationCompat<Todo, Todo> {
  const auditRef = useAuditRef();
  const source = useMemo(() => auditedDeleteTodoMutation(auditRef), [auditRef]);
  return useReactMutation<Todo, Todo>(source);
}

/**
 * Audited mutation hook for saving/updating a todo with repeat handling.
 * Logs appropriate action after successful save.
 */
export function useAuditedSaveTodoMutation(): ReactMutationCompat<
  { todo: Todo; originalTodo: Todo },
  Todo
> {
  const auditRef = useAuditRef();
  const source = useMemo(() => auditedSaveTodoMutation(auditRef), [auditRef]);
  return useReactMutation<{ todo: Todo; originalTodo: Todo }, Todo>(source);
}

/**
 * Audited mutation hook for toggling todo completion.
 * Logs 'complete' or 'uncomplete' action.
 */
export function useAuditedToggleCompletionMutation(): ReactMutationCompat<Todo, Todo> {
  const auditRef = useAuditRef();
  const updateSource = useMemo(() => auditedUpdateTodoMutation(auditRef), [auditRef]);
  const toggleSource = useMemo(
    () =>
      mutation(
        async (todo: Todo) => {
          const action = todo.completed === null ? 'complete' : 'uncomplete';
          return withSpan(
            `todo.${action}`,
            { 'todo.id': todo._id, 'todo.title': todo.title },
            async () => {
              const updatedTodo = {
                ...todo,
                completed: todo.completed === null ? new Date().toISOString() : null,
              };

              const result = await updateSource.run({
                todo: updatedTodo,
                originalTodo: todo,
              });

              await persistRepeatTodo(updatedTodo);

              return result;
            },
          );
        },
        { key: 'todo:audited-toggle-completion' },
      ),
    [updateSource],
  );
  return useReactMutation<Todo, Todo>(toggleSource);
}

/**
 * Audited mutation hook for toggling time tracking.
 * Logs 'time_tracking_start' or 'time_tracking_stop' action.
 */
export function useAuditedToggleTimeTrackingMutation(): ReactMutationCompat<Todo, Todo> {
  const auditRef = useAuditRef();
  const source = useMemo(() => auditedToggleTimeTrackingMutation(auditRef), [auditRef]);
  return useReactMutation<Todo, Todo>(source);
}
