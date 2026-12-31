/**
 * React adapter for the ordito flyout state.
 *
 * The flyout lives in ordito (ordito/views/flyout/flyout_state.ts). This
 * module keeps the historical React context surface (TodoFlyoutProvider /
 * useTodoFlyoutContext / useTodoFlyout) as a thin bridge so the not-yet
 * migrated consumers — the graph view, its row-actions menu, the search
 * result list — keep working while the ordito flyout owns the state.
 */

import { type FC, type ReactNode, useCallback } from 'react';

import type { Todo } from '@eddo/core-client';

import { todoByIdResource } from '../ordito/parent_child_resources';
import { flyout } from '../ordito/views/flyout/flyout_state';
import { useOrditoSignal } from '../ordito_react';

/** Flyout context surface (historical shape, ordito-backed actions). */
interface TodoFlyoutContextValue {
  currentTodo: Todo | null;
  flyoutMode: 'view' | 'edit';
  openTodoId: string | null;
  closeFlyout: () => void;
  openTodo: (todo: Todo) => void;
  openTodoById: (todoId: string) => Promise<void>;
  openTodoInEdit: (todo: Todo) => void;
  updateTodo: (todo: Todo) => void;
}

/** Builds the context value from the ordito singleton's actions. */
function useFlyoutContextValue(): TodoFlyoutContextValue {
  const openTodoId = useOrditoSignal(flyout.openTodoId);
  const flyoutMode = useOrditoSignal(flyout.mode);

  const openTodo = useCallback((todo: Todo): void => flyout.openTodo(todo), []);
  const openTodoInEdit = useCallback((todo: Todo): void => flyout.openTodoInEdit(todo), []);
  const closeFlyout = useCallback((): void => flyout.closeFlyout(), []);
  const openTodoById = useCallback(async (todoId: string): Promise<void> => {
    flyout.openTodoById(todoId);
  }, []);
  // The ordito flyout reads the todo-by-id resource directly; the changes
  // bridge keeps it fresh, so list-side sync is a no-op.
  const updateTodo = useCallback((_todo: Todo): void => undefined, []);

  return {
    closeFlyout,
    currentTodo: openTodoId === null ? null : (todoByIdResource(openTodoId).peek().data ?? null),
    flyoutMode,
    openTodo,
    openTodoById,
    openTodoInEdit,
    openTodoId,
    updateTodo,
  };
}

/**
 * Legacy pass-through provider.
 *
 * Kept so existing React trees (eddo.tsx, test-utils) compile; the ordito
 * flyout singleton does not need a provider.
 */
export const TodoFlyoutProvider: FC<{ children: ReactNode }> = ({ children }) => <>{children}</>;

/**
 * Hook for React components to control the ordito flyout.
 *
 * @return the flyout context surface backed by the ordito state
 */
export const useTodoFlyoutContext = (): TodoFlyoutContextValue => useFlyoutContextValue();

/**
 * Hook for individual todo items to control the flyout.
 *
 * @param todo the todo this component represents
 * @return open/close/isOpen plus the current flyout mode
 */
export const useTodoFlyout = (todo: Todo) => {
  const openTodoId = useOrditoSignal(flyout.openTodoId);
  const mode = useOrditoSignal(flyout.mode);
  const open = useCallback((): void => flyout.openTodo(todo), [todo]);

  return { close: flyout.closeFlyout, isOpen: openTodoId === todo._id, mode, open };
};
