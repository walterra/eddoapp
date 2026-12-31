/**
 * Edit-form schema and todo assembly for the ordito flyout editor.
 *
 * Mirrors the React flyout's edit fields (components/todo_edit_fields.tsx
 * plus todo_blocked_by_field.tsx and todo_parent_field.tsx): every field is
 * a plain optional string the user edits; `parseFlyoutForm` normalizes the
 * raw boundary values and `assembleEditedTodo` rebuilds the full Todo for
 * the audited save mutation. Identity fields (_id/_rev) and non-form state
 * (active time tracking, notes, metadata, blockedBy, auditLog) pass through
 * from the loaded todo.
 */

import {
  array,
  boolean,
  object,
  string,
  type ArraySchema,
  type ObjectSchema,
  type Schema,
} from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import {
  DUE_DATE_PATTERN,
  REPEAT_FORMAT_MESSAGE,
  TITLE_REQUIRED_MESSAGE,
} from '../todo_form/todo_form_schema';

/** Raw edit-form values as the form layer holds them. */
export type FlyoutFormValues = {
  completed?: boolean;
  context?: string;
  description?: string;
  due?: string;
  externalId?: string;
  link?: string;
  parentId?: string;
  repeat?: string;
  scheduledTime?: string;
  tags?: string[];
  title?: string;
};

/** Per-path parse result (local mirror of the core boundary type). */
export type FlyoutFormParseResult =
  { ok: true; value: FlyoutFormValues } | { ok: false; errors: Record<string, string> };

/**
 * Tolerant optional-array schema: keeps the array brand symbols (so the form
 * builds an ArrayNode with addItem/removeAt) while letting `undefined` parse
 * clean. Same workaround as todo_form_schema (walterra/ordito#73).
 */
function optionalArraySchema<T>(inner: ArraySchema<T>): Schema<T[] | undefined> {
  const tolerant: Record<PropertyKey, unknown> = {
    parse: (value: unknown) =>
      value === undefined ? { ok: true, value: undefined } : inner.parse(value),
  };
  for (const symbol of Object.getOwnPropertySymbols(inner)) {
    tolerant[symbol] = Reflect.get(inner, symbol);
  }
  return tolerant as unknown as Schema<T[] | undefined>;
}

/** The edit-form schema: scalars plus the tags array (chips field).
 *
 * Requiredness and format rules live in refines so `validateAll` blocks the
 * save (the boundary parser only normalizes).
 */
export const flyoutFormSchema: ObjectSchema<FlyoutFormValues> = object<FlyoutFormValues>({
  completed: boolean().optional(),
  context: string().optional(),
  description: string().optional(),
  due: string().optional(),
  externalId: string().optional(),
  link: string().optional(),
  parentId: string().optional(),
  repeat: string().optional(),
  scheduledTime: string().optional(),
  tags: optionalArraySchema(array(string().min(1))),
  title: string().optional(),
})
  .refine('title', (values) =>
    values.title === undefined || values.title === '' ? TITLE_REQUIRED_MESSAGE : undefined,
  )
  .refine('due', (values) =>
    values.due !== undefined && !DUE_DATE_PATTERN.test(values.due)
      ? 'Use YYYY-MM-DD format.'
      : undefined,
  )
  .refine('repeat', (values) =>
    values.repeat !== undefined && !/^\d+$/.test(values.repeat) ? REPEAT_FORMAT_MESSAGE : undefined,
  );

/** Coerces a raw value to a trimmed string; empty becomes undefined. */
function asText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/** Validates the required fields and returns the parse error map (if any). */
function collectErrors(values: FlyoutFormValues): Record<string, string> {
  const errors: Record<string, string> = {};
  if (values.title === undefined) errors['title'] = TITLE_REQUIRED_MESSAGE;
  if (values.due !== undefined && !DUE_DATE_PATTERN.test(values.due)) {
    errors['due'] = 'Use YYYY-MM-DD format.';
  }
  if (values.repeat !== undefined && !/^\d+$/.test(values.repeat)) {
    errors['repeat'] = REPEAT_FORMAT_MESSAGE;
  }
  return errors;
}

/** Parses a raw external payload into normalized edit-form values. */
export function parseFlyoutForm(raw: unknown): FlyoutFormParseResult {
  if (typeof raw !== 'object' || raw === null) return { ok: false, errors: {} };
  const source = raw as Record<string, unknown>;
  const values: FlyoutFormValues = {
    completed: source['completed'] === true,
    context: asText(source['context']),
    description: asText(source['description']),
    due: asText(source['due']),
    externalId: asText(source['externalId']),
    link: asText(source['link']),
    parentId: asText(source['parentId']),
    repeat: asText(source['repeat']),
    scheduledTime: asText(source['scheduledTime']),
    tags: Array.isArray(source['tags'])
      ? source['tags'].filter((tag): tag is string => typeof tag === 'string')
      : undefined,
    title: asText(source['title']),
  };
  const errors = collectErrors(values);
  return Object.keys(errors).length === 0 ? { ok: true, value: values } : { ok: false, errors };
}

/** Maps a parsed value back onto the loaded todo for the save mutation.
 *
 * Scheduled-time semantics mirror the React ScheduledTimeField: a set time
 * stamps `timeZone` (the IANA zone passed by the caller), clearing it nulls
 * both fields.
 */
/** Core text/state fields mapped onto the todo. */
function coreFields(
  todo: Todo,
  values: FlyoutFormValues,
): Pick<Todo, 'completed' | 'context' | 'description' | 'due' | 'title'> {
  return {
    completed: values.completed ? (todo.completed ?? new Date().toISOString()) : null,
    context: values.context ?? todo.context,
    description: values.description ?? '',
    due: values.due ?? todo.due,
    title: values.title ?? todo.title,
  };
}

/** Reference, repeat, and scheduling fields mapped onto the todo. */
function referenceFields(
  todo: Todo,
  values: FlyoutFormValues,
  timeZone?: string,
): Pick<
  Todo,
  'externalId' | 'link' | 'parentId' | 'repeat' | 'scheduledTime' | 'scheduledTimeZone' | 'tags'
> {
  const scheduledTime = values.scheduledTime ?? null;
  return {
    externalId: values.externalId ?? null,
    link: values.link ?? null,
    parentId: values.parentId ?? null,
    repeat: values.repeat !== undefined ? Number(values.repeat) : null,
    scheduledTime,
    scheduledTimeZone: scheduledTime !== null ? (timeZone ?? null) : null,
    tags: values.tags ?? todo.tags,
  };
}

export function assembleEditedTodo(todo: Todo, values: FlyoutFormValues, timeZone?: string): Todo {
  return { ...todo, ...coreFields(todo, values), ...referenceFields(todo, values, timeZone) };
}
