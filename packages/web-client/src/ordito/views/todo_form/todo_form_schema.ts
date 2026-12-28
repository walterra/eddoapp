/**
 * ordito form schema for new todos.
 *
 * Mirrors the server's closed alpha4 todo body contract
 * (web-api `todoBodySchema`): the form collects the user-facing subset,
 * `parseTodoForm` normalizes raw values and fills defaults, and
 * `createTodoBody` assembles the exact body POST /api/todos accepts.
 * Identity fields (_id/_rev) stay out — the server generates them.
 */

import { array, object, string, type ArraySchema, type Schema } from '@orditojs/core';

import {
  extractScheduledTimeFromTitle,
  formatDateInTimeZone,
  getSystemTimeZone,
} from '@eddo/core-shared';

import { CONTEXT_DEFAULT } from '../../../constants';

/**
 * Raw form values as the form layer holds them: every field optional,
 * text-typed. A type alias (not an interface) so it satisfies the
 * createForm generic's Record<string, unknown> constraint.
 */
export type TodoFormValues = {
  context?: string;
  description?: string;
  due?: string;
  link?: string;
  parentId?: string;
  repeat?: string;
  tags?: string[];
  title?: string;
};

/** Values after a successful parse: defaults filled, required fields present. */
export type NormalizedTodoFormValues = {
  context: string;
  description: string;
  due: string;
  link: string;
  /** Parent todo id; empty string when unset. */
  parentId: string;
  /** Repeat interval in days as a digit string; absent when unset. */
  repeat?: string;
  tags: string[];
  title: string;
};

/**
 * The parent-todo facts the parse needs (mirrors the React form's
 * `parentTodo` prop): its id seeds parentId, its context the default.
 */
export interface TodoParentRef {
  _id: string;
  context?: string;
}

/** Parse options: IANA timezone for defaults plus an optional fixed parent. */
export interface TodoFormParseOptions {
  timeZone?: string;
  parentTodo?: TodoParentRef;
}

/**
 * Per-path parse result (local mirror: the core barrel does not export
 * BoundaryParseResult, so the structural shape is declared here).
 */
export type TodoFormParseResult =
  { ok: true; value: NormalizedTodoFormValues } | { ok: false; errors: Record<string, string> };

/** Server due-date format: YYYY-MM-DD. */
export const DUE_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Repeat interval format: whole digit strings only. */
export const REPEAT_DAYS_PATTERN = /^\d+$/;

export const TITLE_REQUIRED_MESSAGE = 'Title is required.';
export const DUE_FORMAT_MESSAGE = 'Use YYYY-MM-DD format.';
export const REPEAT_FORMAT_MESSAGE = 'Repeat days must be a whole number of 1 or more.';
export const TAG_REQUIRED_MESSAGE = 'Tag must not be empty.';

/**
 * Workaround for walterra/ordito#73: `array().optional()` drops the array
 * brand, so createForm builds a scalar field (no addItem/removeAt), and a
 * required array never validates because empty arrays collect as undefined.
 * This clone keeps the brand symbols (so the form builds an ArrayNode) while
 * letting `undefined` — the empty-array collect result — parse clean.
 *
 * @param inner the array schema whose item rules and brand symbols are kept
 * @return a schema that tolerates undefined but validates non-undefined
 */
function optionalArraySchema<T>(inner: ArraySchema<T>): Schema<string[] | undefined> {
  const tolerant: Record<PropertyKey, unknown> = {
    parse: (value: unknown) =>
      value === undefined ? { ok: true, value: undefined } : inner.parse(value),
  };
  for (const symbol of Object.getOwnPropertySymbols(inner)) {
    tolerant[symbol] = Reflect.get(inner, symbol);
  }
  return tolerant as unknown as Schema<string[] | undefined>;
}

/**
 * ordito schema for the new-todo form. Title is required; context, due and
 * repeat carry format refines; tags are non-empty strings. Presence of
 * context/due defaults is resolved by `parseTodoForm`, not the schema.
 */
export const todoFormSchema = object<TodoFormValues>({
  title: string().min(1),
  context: string().optional(),
  due: string().optional(),
  link: string().optional(),
  parentId: string().optional(),
  repeat: string().optional(),
  tags: optionalArraySchema(array(string().min(1))),
  description: string().optional(),
})
  .refine('due', (values) =>
    isFilled(values.due) && !DUE_DATE_PATTERN.test(values.due) ? DUE_FORMAT_MESSAGE : undefined,
  )
  .refine('repeat', (values) =>
    isFilled(values.repeat) && !REPEAT_DAYS_PATTERN.test(values.repeat)
      ? REPEAT_FORMAT_MESSAGE
      : undefined,
  );

/** True when the value is a non-empty trimmed string; narrows to string. */
function isFilled(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** Default due date: today in the given timezone, YYYY-MM-DD. */
export function defaultDueDate(timeZone: string = getSystemTimeZone()): string {
  return formatDateInTimeZone(new Date(), timeZone);
}

function parseTitle(raw: Record<string, unknown>, errors: Record<string, string>): string {
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (title === '') errors.title = TITLE_REQUIRED_MESSAGE;
  return title;
}

function parseDue(
  raw: Record<string, unknown>,
  errors: Record<string, string>,
  timeZone: string,
): string {
  const due = typeof raw.due === 'string' ? raw.due.trim() : '';
  if (due === '') return defaultDueDate(timeZone);
  if (!DUE_DATE_PATTERN.test(due)) errors.due = DUE_FORMAT_MESSAGE;
  return due;
}

function parseRepeat(
  raw: Record<string, unknown>,
  errors: Record<string, string>,
): string | undefined {
  const repeat = typeof raw.repeat === 'string' ? raw.repeat.trim() : '';
  if (repeat === '') return undefined;
  if (!REPEAT_DAYS_PATTERN.test(repeat) || parseInt(repeat, 10) < 1) {
    errors.repeat = REPEAT_FORMAT_MESSAGE;
    return undefined;
  }
  return repeat;
}

/** Trims a string field; absent or non-string values normalize to ''. */
function parseTrimmed(raw: Record<string, unknown>, key: string): string {
  return typeof raw[key] === 'string' ? (raw[key] as string).trim() : '';
}

/** Trims tags, drops empties (recording per-index errors) and deduplicates. */
function parseTags(raw: Record<string, unknown>, errors: Record<string, string>): string[] {
  const tags: string[] = [];
  const rawTags = Array.isArray(raw.tags) ? raw.tags : [];
  for (let index = 0; index < rawTags.length; index += 1) {
    const entry = rawTags[index];
    const tag = typeof entry === 'string' ? entry.trim() : '';
    if (tag === '') {
      errors[`tags.${index}`] = TAG_REQUIRED_MESSAGE;
      continue;
    }
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/** Falls back to the fixed parent's context, then CONTEXT_DEFAULT. */
function parseContext(raw: Record<string, unknown>, parentTodo?: TodoParentRef): string {
  const context = parseTrimmed(raw, 'context');
  if (context !== '') return context;
  return parentTodo?.context ?? CONTEXT_DEFAULT;
}

/** Fixed parent wins; otherwise the trimmed input, empty when unset. */
function resolveParentId(raw: Record<string, unknown>, parentTodo?: TodoParentRef): string {
  return parentTodo?._id ?? parseTrimmed(raw, 'parentId');
}

/**
 * Boundary parser: turns raw form values into a normalized todo body value.
 * Wires into `createForm`'s parse hook and runs inside the create mutation.
 * A fixed parent (subtask creation) overrides the parentId input and seeds
 * the context default from its own context.
 *
 * @param raw unknown payload (form values or external data)
 * @param options timezone for date defaults and the fixed parent todo
 * @return normalized values, or per-path errors keyed by dotted path
 */
export function parseTodoForm(
  raw: unknown,
  options: TodoFormParseOptions = {},
): TodoFormParseResult {
  const timeZone = options.timeZone ?? getSystemTimeZone();
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const errors: Record<string, string> = {};
  const title = parseTitle(record, errors);
  const due = parseDue(record, errors, timeZone);
  const repeat = parseRepeat(record, errors);
  const tags = parseTags(record, errors);
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      context: parseContext(record, options.parentTodo),
      description: typeof record.description === 'string' ? record.description : '',
      due,
      link: parseTrimmed(record, 'link'),
      parentId: resolveParentId(record, options.parentTodo),
      repeat,
      tags,
      title,
    },
  };
}

/**
 * The closed alpha4 body accepted by POST /api/todos (todoBodySchema);
 * `_id`/`_rev` are server-generated and stay out.
 */
export interface TodoCreateBody {
  active: Record<string, string | null>;
  completed: string | null;
  context: string;
  description: string;
  due: string;
  /** URL reference; null when the field was left empty. */
  link: string | null;
  /** Parent todo id; null when the field was left empty. */
  parentId: string | null;
  repeat: number | null;
  scheduledTime: string | null;
  scheduledTimeZone: string | null;
  tags: string[];
  title: string;
  version: 'alpha4';
}

/**
 * Builds the POST /api/todos body from parsed values. Extracts a scheduled
 * time from an `HH:mm ` title prefix, mirroring the legacy form behavior.
 *
 * @param values normalized form values (parseTodoForm success shape)
 * @param timeZone IANA timezone for the scheduled time and defaults
 * @return the todo body the server accepts
 */
export function createTodoBody(
  values: NormalizedTodoFormValues,
  timeZone: string = getSystemTimeZone(),
): TodoCreateBody {
  const { title, scheduledTime } = extractScheduledTimeFromTitle(values.title);
  return {
    active: {},
    completed: null,
    context: values.context,
    description: values.description,
    due: values.due,
    link: values.link === '' ? null : values.link,
    parentId: values.parentId === '' ? null : values.parentId,
    repeat: values.repeat === undefined ? null : parseInt(values.repeat, 10),
    scheduledTime,
    scheduledTimeZone: scheduledTime === null ? null : timeZone,
    tags: values.tags,
    title,
    version: 'alpha4',
  };
}
