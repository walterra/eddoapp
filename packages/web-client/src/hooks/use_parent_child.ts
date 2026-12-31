/**
 * Hooks for parent-child todo relationships, backed by the ordito
 * parent/child/byId resources (all keyed under ["todos"]).
 */

import { useMemo } from 'react';

import type { Todo } from '@eddo/core-shared';

import {
  childTodosResource,
  parentTodoResource,
  todoByIdResource,
} from '../ordito/parent_child_resources';
import { type ResourceResult, useResourceResult } from './use_resource_result';

/**
 * Fetches children (subtasks) of a todo by parentId from the server API.
 *
 * @param parentId - The _id of the parent todo
 * @param enabled - Whether the query should run
 * @return query-result view with the child todos, sorted by title
 */
export function useChildTodos(
  parentId: string | null | undefined,
  enabled = true,
): ResourceResult<Todo[]> {
  const id = parentId ?? '';
  const source = useMemo(() => childTodosResource(id), [id]);
  return useResourceResult(source, !!parentId && enabled);
}

/**
 * Fetches the parent todo if parentId is set.
 *
 * @param parentId - The _id of the parent todo
 * @param enabled - Whether the query should run
 * @return query-result view with the parent todo
 */
export function useParentTodo(
  parentId: string | null | undefined,
  enabled = true,
): ResourceResult<Todo> {
  const id = parentId ?? '';
  const source = useMemo(() => parentTodoResource(id), [id]);
  return useResourceResult(source, !!parentId && enabled);
}

/**
 * Fetches a todo by ID (generic version for any relationship lookup).
 *
 * @param todoId - The _id of the todo to fetch
 * @param enabled - Whether the query should run
 * @return query-result view with the todo
 */
export function useTodoById(
  todoId: string | null | undefined,
  enabled = true,
): ResourceResult<Todo> {
  const id = todoId ?? '';
  const source = useMemo(() => todoByIdResource(id), [id]);
  return useResourceResult(source, !!todoId && enabled);
}
