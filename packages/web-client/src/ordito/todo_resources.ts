/**
 * ordito resource layer for the todo REST API.
 *
 * Every read is a keyed ordito resource so the cache, SWR semantics,
 * background revalidation, and prefix invalidation (changes bridge) work
 * across all views. Mutations carry optimistic cache writes with rollback.
 *
 * Key layout: ["todos", "byDueDate", start, end], ["todos", "contexts"],
 * ["todos", "tags"], ["todos", "active"]. The changes bridge invalidates
 * the whole ["todos"] prefix on every server change event.
 */

import { listResourceKeys, mutation, resource, type Mutation, type Resource } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import {
  apiRequest,
  type ActiveTodoIdsResponse,
  type ContextsResponse,
  type TagsResponse,
  type TodoRangeResponse,
} from '../api/http';

const RANGE_SEGMENT = 'byDueDate';

/**
 * Canonical ordito resource key: segments stringified and joined by U+001F.
 *
 * Local mirror of ordito's `resourceKey` until the missing barrel export is
 * fixed upstream (walterra/ordito#66); matches the canonical form so the
 * prefix APIs (listResourceKeys/peekResource/invalidateResources) match.
 */
export function orditoKey(...segments: ReadonlyArray<string | number>): string {
  return segments.map((segment) => String(segment)).join('\u001F');
}

/** Serialized resource key for a date-range todo resource. */
export function todosRangeKey(start: string, end: string): string {
  return orditoKey('todos', RANGE_SEGMENT, start, end);
}

/** Serialized resource key for the contexts aggregation. */
export function contextsKey(): string {
  return orditoKey('todos', 'contexts');
}

/** Serialized resource key for the tags aggregation. */
export function tagsKey(): string {
  return orditoKey('todos', 'tags');
}

/** Serialized resource key for the active time-tracking ids. */
export function activeIdsKey(): string {
  return orditoKey('todos', 'active');
}

/** Fetches todos due within a date range as a keyed resource. */
export function todosInRange(start: string, end: string): Resource<Todo[]> {
  return resource<Todo[]>(
    async (signal) => {
      const query = `start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
      const response = await apiRequest<TodoRangeResponse>(`/api/todos?${query}`, { signal });
      return response.todos;
    },
    { key: todosRangeKey(start, end) },
  );
}

/** Fetches distinct todo contexts as a keyed resource. */
export function contextsResource(): Resource<string[]> {
  return resource<string[]>(
    async (signal) =>
      (await apiRequest<ContextsResponse>('/api/todos/contexts', { signal })).contexts,
    { key: contextsKey() },
  );
}

/** Fetches distinct todo tags as a keyed resource. */
export function tagsResource(): Resource<string[]> {
  return resource<string[]>(
    async (signal) => (await apiRequest<TagsResponse>('/api/todos/tags', { signal })).tags,
    { key: tagsKey() },
  );
}

/** Fetches ids of todos with a running time tracker as a keyed resource. */
export function activeTodoIdsResource(): Resource<string[]> {
  return resource<string[]>(
    async (signal) =>
      (await apiRequest<ActiveTodoIdsResponse>('/api/todos/active', { signal })).ids,
    { key: activeIdsKey() },
  );
}

/** Optimistic-write context surface (ordito's OptimisticContext, structurally). */
interface OptimisticWriter {
  update<T>(key: string, patcher: (previous: T | undefined) => T | undefined): void;
}

/** Patches a todo inside every cached date-range entry that contains it. */
function patchTodoInRanges(
  ctx: OptimisticWriter,
  todoId: string,
  patch: (todo: Todo) => Todo,
): void {
  for (const key of listResourceKeys(['todos', RANGE_SEGMENT])) {
    ctx.update<Todo[]>(key, (previous) =>
      previous?.map((todo) => (todo._id === todoId ? patch(todo) : todo)),
    );
  }
}

/** Sends a full todo body to the update endpoint. */
async function putTodo(todo: Todo): Promise<Todo> {
  return apiRequest<Todo>(`/api/todos/${encodeURIComponent(todo._id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(todo),
  });
}

/**
 * Optimistic complete/uncomplete mutation.
 *
 * @param todo the todo to toggle
 * @return mutation whose run(target) flips completion with cache rollback on error
 */
export function toggleCompletedMutation(): Mutation<{ todo: Todo }, Todo> {
  return mutation(
    async ({ todo }: { todo: Todo }) =>
      putTodo({ ...todo, completed: todo.completed ? null : new Date().toISOString() }),
    {
      key: 'todo:toggle',
      optimistic: ({ todo }, ctx) => {
        const completed = todo.completed ? null : new Date().toISOString();
        patchTodoInRanges(ctx, todo._id, (current) => ({ ...current, completed }));
      },
    },
  );
}

/**
 * Optimistic update mutation.
 *
 * @return mutation whose run(todo) persists edits with cache rollback on error
 */
export function updateTodoMutation(): Mutation<Todo, Todo> {
  return mutation(async (todo: Todo) => putTodo(todo), {
    key: 'todo:update',
    optimistic: (todo, ctx) => {
      patchTodoInRanges(ctx, todo._id, (current) => ({ ...current, ...todo }));
    },
  });
}

/**
 * Delete mutation. Removes the todo optimistically from cached ranges.
 *
 * @return mutation whose run(todoId) deletes with cache rollback on error
 */
export function deleteTodoMutation(): Mutation<string, void> {
  return mutation(
    async (todoId: string) => {
      await apiRequest<void>(`/api/todos/${encodeURIComponent(todoId)}`, { method: 'DELETE' });
    },
    {
      key: 'todo:delete',
      optimistic: (todoId, ctx) => {
        for (const key of listResourceKeys(['todos', RANGE_SEGMENT])) {
          ctx.update<Todo[]>(key, (previous) => previous?.filter((todo) => todo._id !== todoId));
        }
      },
    },
  );
}
