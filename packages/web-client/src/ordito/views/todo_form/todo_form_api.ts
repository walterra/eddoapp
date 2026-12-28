/**
 * ordito create-todo API layer: the POST /api/todos mutation and mapping
 * of server validation failures into per-field errors.
 *
 * The POST goes through a local fetch wrapper instead of `apiRequest`:
 * apiRequest's ApiError keeps only the top-level message string and drops
 * the response body, while the per-field server errors (a required feature,
 * applied through `FormApi.applyServerErrors`) need the validation
 * `details` the server attaches to 400 responses. Noted in PARITY.md.
 */

import { mutation, type Mutation } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { getAuthToken } from '../../../api/http';

import {
  createTodoBody,
  parseTodoForm,
  type TodoCreateBody,
  type TodoFormParseOptions,
  type TodoFormValues,
} from './todo_form_schema';

/**
 * Error thrown when POST /api/todos fails. Carries the server's per-field
 * validation messages keyed by dotted path (`title`, `tags.0`) for
 * `form.applyServerErrors`.
 */
export class TodoCreateError extends Error {
  /** Per-field server messages keyed by dotted path; empty when not per-field. */
  readonly fieldErrors: Readonly<Record<string, string>>;

  /** @param message top-level failure message from the server */
  /** @param fieldErrors per-field messages keyed by dotted path */
  constructor(message: string, fieldErrors: Readonly<Record<string, string>>) {
    super(message);
    this.name = 'TodoCreateError';
    this.fieldErrors = fieldErrors;
  }
}

/** Shape of a failed create response body. */
interface CreateErrorBody {
  error?: unknown;
  errors?: unknown;
  details?: unknown;
}

/** Extracts the top-level message string from a failed response body. */
function bodyMessage(body: CreateErrorBody, status: number): string {
  return typeof body.error === 'string' ? body.error : `Request failed with status ${status}`;
}

/** Reads a flat `{ path: message }` record when present. */
function fieldErrorsFromRecord(errors: unknown): Record<string, string> {
  if (typeof errors !== 'object' || errors === null || Array.isArray(errors)) return {};
  const out: Record<string, string> = {};
  for (const [key, message] of Object.entries(errors as Record<string, unknown>)) {
    if (typeof message === 'string') out[key] = message;
  }
  return out;
}

/**
 * Maps the server's validation `details` (code/path/message entries) into
 * dotted-path errors; the first message per path wins.
 */
function fieldErrorsFromDetails(details: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!Array.isArray(details)) return out;
  for (const entry of details) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { path, message } = entry as { path?: unknown; message?: unknown };
    if (typeof message !== 'string' || !Array.isArray(path)) continue;
    const key = path.map((segment) => String(segment)).join('.');
    if (out[key] === undefined) out[key] = message;
  }
  return out;
}

/** Extracts per-field errors from a failed create response body. */
export function fieldErrorsFromErrorBody(body: CreateErrorBody): Record<string, string> {
  const fromRecord = fieldErrorsFromRecord(body.errors);
  return Object.keys(fromRecord).length > 0 ? fromRecord : fieldErrorsFromDetails(body.details);
}

/**
 * POSTs a todo body with the auth token from localStorage.
 *
 * @param body the alpha4 todo body
 * @return the created todo
 * @throws TodoCreateError when the server rejects the body
 */
async function postTodoBody(body: TodoCreateBody): Promise<Todo> {
  const token = getAuthToken();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch('/api/todos', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const errorBody = (await response.json().catch(() => ({}))) as CreateErrorBody;
    throw new TodoCreateError(
      bodyMessage(errorBody, response.status),
      fieldErrorsFromErrorBody(errorBody),
    );
  }
  return (await response.json()) as Todo;
}

/**
 * Create-todo mutation: parses raw form values through the boundary parser
 * (client-side failures surface as per-field errors without a request) and
 * POSTs the normalized body. The parse options carry the user timezone and
 * the fixed parent todo (subtask creation).
 *
 * @param options timezone and fixed-parent parse options
 * @return mutation whose run(values) creates the todo
 */
export function createTodoMutation(
  options: TodoFormParseOptions = {},
): Mutation<TodoFormValues, Todo> {
  return mutation(
    async (values: TodoFormValues) => {
      const parsed = parseTodoForm(values, options);
      if (!parsed.ok) {
        throw new TodoCreateError('Invalid form values', parsed.errors);
      }
      return postTodoBody(createTodoBody(parsed.value, options.timeZone));
    },
    { key: 'todo:create' },
  );
}
