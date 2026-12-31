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

import {
  listResourceKeys,
  mutation,
  peekResource,
  resourceKey,
  type Mutation,
  type Resource,
} from '@orditojs/core';

import type { Activity, Todo } from '@eddo/core-shared';

import { trackedResource } from './tracked_resource';

import {
  apiRequest,
  type ActiveTodoIdsResponse,
  type ContextsResponse,
  type TagsResponse,
  type TodoRangeResponse,
} from '../api/http';

const RANGE_SEGMENT = 'byDueDate';

/** Key segment of the per-window activity resources. */
const ACTIVITY_SEGMENT = 'activities';

// Canonical resource keys via ordito's resourceKey (fixed upstream in
// @orditojs/core 0.8.1, walterra/ordito#66).
export { resourceKey as orditoKey } from '@orditojs/core';

/** Serialized resource key for a date-range todo resource. */
export function todosRangeKey(start: string, end: string): string {
  return resourceKey('todos', RANGE_SEGMENT, start, end);
}

/** Serialized resource key for the contexts aggregation. */
export function contextsKey(): string {
  return resourceKey('todos', 'contexts');
}

/** Serialized resource key for the tags aggregation. */
export function tagsKey(): string {
  return resourceKey('todos', 'tags');
}

/** Serialized resource key for the active time-tracking ids. */
export function activeIdsKey(): string {
  return resourceKey('todos', 'active');
}

/**
 * Serialized resource key for one expanded activity window.
 *
 * Activities derive from todos, so the key lives under the ["todos"] prefix
 * the changes bridge invalidates.
 */
export function activityRangeKey(startKey: string, endKey: string, timeZone: string): string {
  return resourceKey('todos', ACTIVITY_SEGMENT, startKey, endKey, timeZone);
}

/** Fetches todos due within a date range as a keyed resource. */
export function todosInRange(start: string, end: string): Resource<Todo[]> {
  return trackedResource<Todo[]>(
    async (signal) => {
      const query = `start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
      const response = await apiRequest<TodoRangeResponse>(`/api/todos?${query}`, { signal });
      return response.todos;
    },
    { key: todosRangeKey(start, end) },
  );
}

/**
 * Placeholder todos for a range: every cached todo from other date-range
 * entries whose due date falls inside the range, deduplicated by id.
 * Renders instantly while the exact range still loads.
 *
 * @param start range start (YYYY-MM-DD)
 * @param end range end (YYYY-MM-DD)
 * @return matching todos, or undefined when nothing cached matches
 */
export function placeholderTodosForRange(start: string, end: string): Todo[] | undefined {
  const cached = listResourceKeys(['todos', RANGE_SEGMENT]).flatMap(
    (key) => peekResource<Todo[]>(key) ?? [],
  );
  const matching = cached.filter((todo) => todo.due >= start && todo.due <= end);
  const unique = [...new Map(matching.map((todo) => [todo._id, todo])).values()];
  return unique.length > 0 ? unique : undefined;
}

/** Fetches distinct todo contexts as a keyed resource. */
export function contextsResource(): Resource<string[]> {
  return trackedResource<string[]>(
    async (signal) =>
      (await apiRequest<ContextsResponse>('/api/todos/contexts', { signal })).contexts,
    { key: contextsKey() },
  );
}

/** Fetches distinct todo tags as a keyed resource. */
export function tagsResource(): Resource<string[]> {
  return trackedResource<string[]>(
    async (signal) => (await apiRequest<TagsResponse>('/api/todos/tags', { signal })).tags,
    { key: tagsKey() },
  );
}

/** Fetches ids of todos with a running time tracker as a keyed resource. */
export function activeTodoIdsResource(): Resource<string[]> {
  return trackedResource<string[]>(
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
export function patchTodoInRanges(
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

/** Checks whether a todo has a running (unended) time-tracker entry. */
export function isTodoTimeTrackingActive(todo: Todo): boolean {
  return !!(todo.active && Object.values(todo.active).some((value) => value === null));
}

/** Patches an updated todo into every cached activity window that shows it. */
export function patchActivityInRanges(ctx: OptimisticWriter, updatedTodo: Todo): void {
  for (const key of listResourceKeys(['todos', ACTIVITY_SEGMENT])) {
    ctx.update<Activity[]>(key, (previous) =>
      previous?.map((activity) =>
        activity.id === updatedTodo._id ? { ...activity, doc: updatedTodo } : activity,
      ),
    );
  }
}

/** Adds or removes a todo id from the cached active time-tracking ids. */
export function patchActiveIdsForTodo(ctx: OptimisticWriter, updatedTodo: Todo): void {
  ctx.update<string[]>(activeIdsKey(), (previous) => {
    const current = previous ?? [];
    const isNowActive = isTodoTimeTrackingActive(updatedTodo);
    const wasActive = current.includes(updatedTodo._id);
    if (isNowActive && !wasActive) return [...current, updatedTodo._id];
    if (!isNowActive && wasActive) return current.filter((id) => id !== updatedTodo._id);
    return previous;
  });
}

/**
 * Optimistically removes a todo from every cached surface: date ranges,
 * activity windows, and the active time-tracking ids.
 *
 * @param ctx optimistic write context of the running mutation
 * @param todoId id of the deleted todo
 */
export function removeTodoFromCachedTodos(ctx: OptimisticWriter, todoId: string): void {
  for (const key of listResourceKeys(['todos', RANGE_SEGMENT])) {
    ctx.update<Todo[]>(key, (previous) => previous?.filter((todo) => todo._id !== todoId));
  }
  for (const key of listResourceKeys(['todos', ACTIVITY_SEGMENT])) {
    ctx.update<Activity[]>(key, (previous) =>
      previous?.filter((activity) => activity.id !== todoId),
    );
  }
  ctx.update<string[]>(activeIdsKey(), (previous) => previous?.filter((id) => id !== todoId));
}

/**
 * Sends a todo body to the update endpoint, stripping server-managed fields.
 *
 * The closed API schema (web-api todos_schemas) rejects `_`-prefixed fields;
 * the URL carries the id and the server revision always wins (React parity:
 * api/http.ts updateTodo).
 *
 * @param todo todo document with updated fields
 * @return the saved todo from the server
 */
async function putTodo(todo: Todo): Promise<Todo> {
  const { _id, _rev, ...fields } = todo;
  void _id;
  void _rev;
  return apiRequest<Todo>(`/api/todos/${encodeURIComponent(todo._id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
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
