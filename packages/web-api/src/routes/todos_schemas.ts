/**
 * Boundary schemas for the todo REST API.
 * Validates todo bodies, bulk payloads and date-range query parameters
 * with the shared schema parsers (no direct Zod, repo policy pnpm check:no-zod).
 */
import {
  arr,
  createSchemaParser,
  lit,
  map,
  nullable,
  num,
  obj,
  opt,
  str,
  union,
  unknown,
} from '@eddo/core-shared/validation/schema_parser';

const DATE_PATTERN = '^\\d{4}-\\d{2}-\\d{2}$';
const ISO_DATETIME_PATTERN = '^\\d{4}-\\d{2}-\\d{2}T';

const noteSchema = obj({
  attachments: opt(arr(str())),
  content: str(),
  createdAt: str(),
  id: str(),
  updatedAt: opt(str()),
});

/** Fields of the alpha4 todo body shared by create, update and bulk payloads. */
const todoBodyFields = {
  active: map(nullable(str())),
  auditLog: opt(arr(str())),
  blockedBy: opt(arr(str())),
  completed: nullable(str()),
  context: str(),
  description: str(),
  due: str(),
  externalId: opt(nullable(str())),
  link: nullable(str()),
  metadata: opt(map(union([str(), arr(str())]))),
  notes: opt(arr(noteSchema)),
  parentId: opt(nullable(str())),
  repeat: nullable(num()),
  scheduledTime: opt(nullable(str())),
  scheduledTimeZone: opt(nullable(str())),
  tags: arr(str()),
  title: str(),
  version: lit('alpha4'),
};

/** Closed schema: unknown fields and `_`-prefixed fields (except stripped `_rev`) are rejected. */
export const todoBodySchema = createSchemaParser(obj({ ...todoBodyFields }));

/** Bulk item schema: identifies the target document, server-controlled fields stay out. */
export const bulkTodoSchema = createSchemaParser(obj({ _id: str(), ...todoBodyFields }));

/** Bulk request schema; individual items are validated per item to allow partial failures. */
export const bulkRequestSchema = createSchemaParser(obj({ todos: arr(unknown()) }));

/** Date-range query schema for GET /api/todos. */
export const dateRangeQuerySchema = createSchemaParser(
  obj({
    end: str({ pattern: DATE_PATTERN }),
    start: str({ pattern: DATE_PATTERN }),
  }),
);

/** Children query schema for GET /api/todos/children; parents is a comma-separated id list. */
export const childrenQuerySchema = createSchemaParser(obj({ parents: str() }));

/** Activities window schema for GET /api/todos/activities; ISO UTC datetime keys. */
export const activitiesWindowQuerySchema = createSchemaParser(
  obj({
    end: str({ pattern: ISO_DATETIME_PATTERN }),
    start: str({ pattern: ISO_DATETIME_PATTERN }),
  }),
);

export type TodoBody = ReturnType<typeof todoBodySchema.parse>;
export type BulkTodo = ReturnType<typeof bulkTodoSchema.parse>;
export type DateRangeQuery = ReturnType<typeof dateRangeQuerySchema.parse>;
export type ChildrenQuery = ReturnType<typeof childrenQuerySchema.parse>;
export type ActivitiesWindowQuery = ReturnType<typeof activitiesWindowQuerySchema.parse>;

/** Splits a comma-separated parents query value into trimmed non-empty ids. */
export function parseParentIds(query: ChildrenQuery): string[] {
  return query.parents
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '');
}

/** Removes a client-supplied `_rev` so the server revision always wins. */
export function removeClientRevision(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return body;
  const fields: Record<string, unknown> = { ...(body as Record<string, unknown>) };
  delete fields['_rev'];
  return fields;
}
