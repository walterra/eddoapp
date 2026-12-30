/**
 * Authenticated JSON fetch helpers for the server API.
 * All requests carry the JWT from localStorage and use same-origin paths.
 */

import type { NewTodo, Todo } from '@eddo/core-shared';

/** Error thrown when the server rejects an API request. */
export class ApiError extends Error {
  /** HTTP status code of the failed response */
  readonly status: number;

  /** @param status HTTP status code */
  /** @param message error message from the server */
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Reads the auth token from localStorage. @return JWT token or null */
export function getAuthToken(): string | null {
  const stored = localStorage.getItem('authToken');
  if (!stored) return null;
  try {
    return JSON.parse(stored).token ?? null;
  } catch {
    return null;
  }
}

/** Extracts a server error message from a failed JSON response. */
async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: string };
    return body.error ?? `Request failed with status ${response.status}`;
  } catch {
    return `Request failed with status ${response.status}`;
  }
}

/**
 * Sends an API request and parses the JSON response.
 * Throws ApiError when the server responds with a non-2xx status.
 *
 * @param path API path (e.g. '/api/todos')
 * @param init fetch options; Authorization header is added automatically
 * @return parsed JSON response body
 */
export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const headers = new Headers(init?.headers);
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(path, { ...init, headers });
  if (!response.ok) {
    throw new ApiError(response.status, await extractErrorMessage(response));
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** Response of the todo date-range endpoint. */
export interface TodoRangeResponse {
  todos: Todo[];
}

/** Response of the contexts endpoint. */
export interface ContextsResponse {
  contexts: string[];
}

/** Response of the tags endpoint. */
export interface TagsResponse {
  tags: string[];
}

/** Response of the active time-tracking endpoint. */
export interface ActiveTodoIdsResponse {
  ids: string[];
}

/** Response of the activities endpoint: todos carrying activity entries. */
export interface ActivityTodosResponse {
  todos: Todo[];
}

/** Response of the bulk update endpoint. */
export interface BulkUpdateResponse {
  updated: Todo[];
  failed: Array<{ id: string; error: string }>;
}

/**
 * Fetches todos due within a date range.
 *
 * @param startDate start date in YYYY-MM-DD format
 * @param endDate end date in YYYY-MM-DD format
 * @return todos in the range
 */
export async function fetchTodosByDateRange(startDate: string, endDate: string): Promise<Todo[]> {
  const params = new URLSearchParams({ start: startDate, end: endDate });
  const response = await apiRequest<TodoRangeResponse>(`/api/todos?${params.toString()}`);
  return response.todos;
}

/**
 * Fetches direct children of the given parent todo ids.
 *
 * @param parentIds parent todo document IDs
 * @return child todos across all parents
 */
export async function fetchChildTodos(parentIds: string[]): Promise<Todo[]> {
  if (parentIds.length === 0) return [];
  const params = new URLSearchParams({ parents: parentIds.join(',') });
  const response = await apiRequest<TodoRangeResponse>(`/api/todos/children?${params.toString()}`);
  return response.todos;
}

/** Fetches all distinct contexts. @return sorted context names */
export async function fetchContexts(): Promise<string[]> {
  const response = await apiRequest<ContextsResponse>('/api/todos/contexts');
  return response.contexts;
}

/** Fetches all distinct tags. @return sorted tag names */
export async function fetchTags(): Promise<string[]> {
  const response = await apiRequest<TagsResponse>('/api/todos/tags');
  return response.tags;
}

/** Fetches IDs of todos with an active (running) time-tracking entry. */
export async function fetchActiveTodoIds(): Promise<string[]> {
  const response = await apiRequest<ActiveTodoIdsResponse>('/api/todos/active');
  return response.ids;
}

/** Fetches todos carrying activity entries for time-tracking expansion. */
/**
 * Fetches todos with activity entries overlapping the UTC window.
 *
 * @param startKey window start in ISO UTC format
 * @param endKey window end in ISO UTC format
 * @return todos carrying the matching activity entries
 */
export async function fetchActivityTodos(startKey: string, endKey: string): Promise<Todo[]> {
  const params = new URLSearchParams({ start: startKey, end: endKey });
  const response = await apiRequest<ActivityTodosResponse>(
    `/api/todos/activities?${params.toString()}`,
  );
  return response.todos;
}

/**
 * Fetches a single todo.
 *
 * @param id todo document ID
 * @return the todo
 */
export async function fetchTodo(id: string): Promise<Todo> {
  return apiRequest<Todo>(`/api/todos/${encodeURIComponent(id)}`);
}

/**
 * Creates a todo. Identity fields (_id, _rev) are stripped: the server assigns
 * the document id and rejects unknown keys.
 *
 * @param newTodo todo payload
 * @return the created todo with _id and _rev
 */
export async function createTodo(newTodo: NewTodo): Promise<Todo> {
  const { _id, ...fields } = newTodo;
  void _id;
  return apiRequest<Todo>('/api/todos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  });
}

/**
 * Updates a todo. The server merges fields onto the current revision;
 * identity fields (_id, _rev) are stripped because the URL carries the id.
 *
 * @param id todo document ID
 * @param todo todo payload with updated fields
 * @return the saved todo
 */
export async function updateTodo(id: string, todo: Todo): Promise<Todo> {
  const { _id, _rev, ...fields } = todo;
  void _id;
  void _rev;
  return apiRequest<Todo>(`/api/todos/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  });
}

/**
 * Deletes a todo.
 *
 * @param id todo document ID
 */
export async function deleteTodo(id: string): Promise<void> {
  await apiRequest<{ status: string }>(`/api/todos/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/**
 * Updates multiple todos sequentially on the server.
 *
 * @param todos todos with updated fields
 * @return successfully updated todos and per-todo failures
 */
export async function bulkUpdateTodos(todos: Todo[]): Promise<BulkUpdateResponse> {
  return apiRequest<BulkUpdateResponse>('/api/todos/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ todos }),
  });
}
