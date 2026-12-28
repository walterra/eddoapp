/**
 * ordito resource ports for parent-child todo relationships.
 *
 * All keys live under the ["todos"] prefix so the changes bridge
 * invalidates them together with the range resources.
 */

import { resourceKey, type Resource } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { fetchChildTodos, fetchTodo } from '../api/http';
import { trackedResource } from './tracked_resource';

/** Serialized resource key for a parent's children list. */
export function childTodosKey(parentId: string): string {
  return resourceKey('todos', 'children', parentId);
}

/** Serialized resource key for a parent todo lookup. */
export function parentTodoKey(parentId: string): string {
  return resourceKey('todos', 'parent', parentId);
}

/** Serialized resource key for a todo-by-id lookup. */
export function todoByIdKey(todoId: string): string {
  return resourceKey('todos', 'byId', todoId);
}

/**
 * Fetches children (subtasks) of a todo, sorted by title.
 *
 * @param parentId _id of the parent todo
 * @return keyed resource of the child todos
 */
export function childTodosResource(parentId: string): Resource<Todo[]> {
  return trackedResource<Todo[]>(
    async (signal) => {
      const children = await fetchChildTodos([parentId]);
      void signal;
      return children.sort((a, b) => a.title.localeCompare(b.title));
    },
    { key: childTodosKey(parentId) },
  );
}

/**
 * Fetches the parent todo of a subtask.
 *
 * @param parentId _id of the parent todo
 * @return keyed resource of the parent todo
 */
export function parentTodoResource(parentId: string): Resource<Todo> {
  return trackedResource<Todo>(
    async (signal) => {
      void signal;
      return fetchTodo(parentId);
    },
    { key: parentTodoKey(parentId) },
  );
}

/**
 * Fetches a todo by id (generic relationship lookup).
 *
 * @param todoId _id of the todo to fetch
 * @return keyed resource of the todo
 */
export function todoByIdResource(todoId: string): Resource<Todo> {
  return trackedResource<Todo>(
    async (signal) => {
      void signal;
      return fetchTodo(todoId);
    },
    { key: todoByIdKey(todoId) },
  );
}
