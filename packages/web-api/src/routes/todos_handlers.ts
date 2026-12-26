/**
 * Todo database operations backing the todo REST API.
 * Mango queries, aggregation helpers and document merge semantics.
 */
import { type TodoAlpha4 } from '@eddo/core-shared';
import type { DocumentScope, MangoQuery } from 'nano';

import {
  bulkTodoSchema,
  parseParentIds,
  removeClientRevision,
  type ActivitiesWindowQuery,
  type ChildrenQuery,
  type DateRangeQuery,
  type TodoBody,
} from './todos_schemas';

/** Nano document scope for alpha4 todos; the unit-test boundary for all handlers. */
export type TodoDb = DocumentScope<TodoAlpha4>;

/** Todo document as returned by CouchDB with its identity fields. */
export type StoredTodo = TodoAlpha4 & { _id: string; _rev: string };

export interface BulkFailure {
  readonly id: string;
  readonly error: string;
}

const RANGE_LIMIT = 10000;
const AGGREGATION_PAGE_LIMIT = 1000;
const MAX_AGGREGATION_PAGES = 20;
/** Upper bound for view queries feeding aggregations and activities. */
const VIEW_ROW_LIMIT = 100000;

/** Activity window in UTC ISO key format for overlap filtering. */
export interface ActivityWindow {
  readonly startKey: string;
  readonly endKey: string;
}

/** Row shape emitted by the todos_by_active/byActive view. */
interface ActivityViewRow {
  readonly id: string;
  readonly value: { readonly from: string; readonly to: string | null };
}

/** Checks if a nano error is a 404 not found. */
export function isNotFoundError(error: unknown): boolean {
  return Boolean(
    error && typeof error === 'object' && 'statusCode' in error && error.statusCode === 404,
  );
}

/** Sorts todos by due date, then by id for a deterministic order. */
function sortByDueThenId(todos: readonly TodoAlpha4[]): TodoAlpha4[] {
  return [...todos].sort((a, b) =>
    a.due === b.due ? a._id.localeCompare(b._id) : a.due.localeCompare(b.due),
  );
}

/** Collects trimmed non-empty strings from a string or string-array value. */
function toTrimmedStrings(value: unknown): string[] {
  const candidates = Array.isArray(value) ? value : [value];
  return candidates
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
    .map((entry) => entry.trim());
}

/** Checks if a todo has at least one running activity (null end time). */
function hasOpenActivity(todo: { active?: Record<string, string | null> }): boolean {
  return Object.values(todo.active ?? {}).some((end) => end === null);
}

/** Runs a Mango query over all pages, bounded by MAX_AGGREGATION_PAGES. */
async function collectPages(
  db: TodoDb,
  query: Omit<MangoQuery, 'bookmark' | 'limit'>,
): Promise<StoredTodo[]> {
  const docs: StoredTodo[] = [];
  let bookmark: string | undefined;
  let pages = 0;
  do {
    const page = await db.find({ ...query, bookmark, limit: AGGREGATION_PAGE_LIMIT });
    docs.push(...page.docs);
    bookmark = page.bookmark;
    pages += 1;
  } while (bookmark !== undefined && pages < MAX_AGGREGATION_PAGES);
  return docs;
}

/** Merges update fields onto the current document, keeping the server _id and _rev. */
export function mergeTodoUpdate(current: StoredTodo, update: TodoBody): TodoAlpha4 {
  return { ...current, ...update, _id: current._id, _rev: current._rev };
}

/** Extracts a bulk item id for failure reporting without trusting the payload. */
function extractItemId(item: unknown): string {
  if (typeof item !== 'object' || item === null) return '';
  const id = (item as { _id?: unknown })._id;
  return typeof id === 'string' ? id : '';
}

/** Formats the first schema issue as a compact bulk failure message. */
function firstIssueMessage(error: {
  issues: readonly { path: string; message: string }[];
}): string {
  const [first] = error.issues;
  return first ? `${first.path} ${first.message}`.trim() : 'invalid todo';
}

/** Lists todos due in the given date range. */
export async function listTodosInRange(db: TodoDb, query: DateRangeQuery): Promise<TodoAlpha4[]> {
  const page = await db.find({
    limit: RANGE_LIMIT,
    selector: { due: { $gte: query.start, $lte: query.end }, version: 'alpha4' },
    sort: [{ due: 'asc' }],
    use_index: 'version-due-index',
  });
  return sortByDueThenId(page.docs);
}

/** Lists direct children of the given parent todo ids. */
export async function listChildrenByParents(
  db: TodoDb,
  query: ChildrenQuery,
): Promise<TodoAlpha4[]> {
  const parentIds = parseParentIds(query);
  if (parentIds.length === 0) return [];
  const page = await db.find({
    limit: RANGE_LIMIT,
    selector: { parentId: { $in: parentIds }, version: 'alpha4' },
  });
  return page.docs;
}

/** Lists distinct non-empty trimmed todo contexts using the contexts reduce view. */
export async function listContexts(db: TodoDb): Promise<string[]> {
  try {
    const result = await db.view('contexts', 'by_context', { group_level: 1 });
    return result.rows.map((row) => String(row.key)).sort();
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
    return listContextsFallback(db);
  }
}

/** Mango fallback for contexts when the reduce view does not exist yet. */
async function listContextsFallback(db: TodoDb): Promise<string[]> {
  const docs = await collectPages(db, {
    fields: ['context'],
    selector: { version: 'alpha4' },
  });
  const values = docs.flatMap((doc) => toTrimmedStrings(doc.context));
  return [...new Set(values)].sort();
}

/** Lists distinct non-empty trimmed tags using the tags reduce view. */
export async function listTags(db: TodoDb): Promise<string[]> {
  try {
    const result = await db.view('tags', 'by_tag', { group_level: 1 });
    return result.rows.map((row) => String(row.key)).sort();
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
    return listTagsFallback(db);
  }
}

/** Mango fallback for tags when the reduce view does not exist yet. */
async function listTagsFallback(db: TodoDb): Promise<string[]> {
  const docs = await collectPages(db, { fields: ['tags'], selector: { version: 'alpha4' } });
  const values = docs.flatMap((doc) => toTrimmedStrings(doc.tags));
  return [...new Set(values)].sort();
}

/** Lists ids of todos with at least one running activity using the tracking view. */
export async function listActiveIds(db: TodoDb): Promise<string[]> {
  let ids: string[];
  try {
    const result = await db.view('todos_by_time_tracking_active', 'byTimeTrackingActive', {
      limit: VIEW_ROW_LIMIT,
    });
    ids = [...new Set(result.rows.map((row) => row.id))];
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
    return listActiveIdsFallback(db);
  }
  if (ids.length === 0) return [];
  const docs = await fetchAlpha4Docs(db, ids);
  return docs.filter(hasOpenActivity).map((doc) => doc._id);
}

/** Mango fallback for running-activity ids when the tracking view does not exist yet. */
async function listActiveIdsFallback(db: TodoDb): Promise<string[]> {
  const docs = await collectPages(db, { fields: ['active'], selector: { version: 'alpha4' } });
  return docs.filter(hasOpenActivity).map((doc) => doc._id);
}

/** Fetches alpha4 todo documents for the given ids in one bulk request. */
async function fetchAlpha4Docs(db: TodoDb, ids: readonly string[]): Promise<StoredTodo[]> {
  const response = await db.fetch({ keys: [...ids] });
  return response.rows.flatMap((row) => {
    const doc = (row as { doc?: StoredTodo }).doc;
    if (!doc || doc.version !== 'alpha4') return [];
    return [doc];
  });
}

/** Collects todo ids whose activity entries overlap the given UTC window. */
function collectOverlappingIds(rows: readonly ActivityViewRow[], window: ActivityWindow): string[] {
  const overlapping = new Set<string>();
  for (const row of rows) {
    const to = row.value?.to;
    // Overlap: entry started at or before the window end and has not ended
    // before the window start (null end means still running).
    if (to === null || to >= window.startKey) overlapping.add(row.id);
  }
  return [...overlapping];
}

/** Lists todos with activity entries overlapping the UTC window, via the active view. */
export async function listActivityTodos(
  db: TodoDb,
  query: ActivitiesWindowQuery,
): Promise<StoredTodo[]> {
  const window: ActivityWindow = { startKey: query.start, endKey: query.end };
  let rows: ActivityViewRow[];
  try {
    const result = await db.view<{ from: string; to: string | null }>(
      'todos_by_active',
      'byActive',
      { endkey: window.endKey, limit: VIEW_ROW_LIMIT },
    );
    rows = result.rows.map((row) => ({ id: row.id, value: row.value }));
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
    return listActivityTodosFallback(db);
  }
  const overlappingIds = collectOverlappingIds(rows, window);
  if (overlappingIds.length === 0) return [];
  return fetchAlpha4Docs(db, overlappingIds);
}

/** Mango fallback for activity todos when the active view does not exist yet. */
async function listActivityTodosFallback(db: TodoDb): Promise<StoredTodo[]> {
  return collectPages(db, {
    fields: ['active'],
    selector: { version: 'alpha4', active: { $exists: true, $ne: {} } },
  });
}

/** Fetches a todo by id; throws the nano 404 when missing. */
export async function getTodo(db: TodoDb, id: string): Promise<TodoAlpha4> {
  return db.get(id);
}

/** Creates a todo without _id, letting CouchDB generate it. */
export async function createTodo(db: TodoDb, body: TodoBody): Promise<TodoAlpha4> {
  const result = await db.insert({ ...body } as TodoAlpha4);
  return { ...body, _id: result.id, _rev: result.rev };
}

/** Merges the update onto the current document revision and stores it. */
export async function updateTodo(db: TodoDb, id: string, update: TodoBody): Promise<TodoAlpha4> {
  const current = await db.get(id);
  const merged = mergeTodoUpdate(current, update);
  const result = await db.insert(merged);
  return { ...merged, _rev: result.rev };
}

/** Deletes a todo using its current revision; throws the nano 404 when missing. */
export async function deleteTodo(db: TodoDb, id: string): Promise<void> {
  const current = await db.get(id);
  await db.destroy(id, current._rev);
}

/** Applies one bulk item with per-item validation and error capture. */
async function applyBulkItem(
  db: TodoDb,
  item: unknown,
  updated: TodoAlpha4[],
  failed: BulkFailure[],
): Promise<void> {
  const parsed = bulkTodoSchema.safeParse(removeClientRevision(item));
  if (!parsed.success) {
    failed.push({ id: extractItemId(item), error: firstIssueMessage(parsed.error) });
    return;
  }
  try {
    const current = await db.get(parsed.data._id);
    const merged = mergeTodoUpdate(current, parsed.data);
    const result = await db.insert(merged);
    updated.push({ ...merged, _rev: result.rev });
  } catch (error) {
    failed.push({
      id: parsed.data._id,
      error: isNotFoundError(error) ? 'Todo not found' : 'Update failed',
    });
  }
}

/** Updates todos sequentially with the same merge semantics as PUT. */
export async function bulkUpdateTodos(
  db: TodoDb,
  items: readonly unknown[],
): Promise<{ updated: TodoAlpha4[]; failed: BulkFailure[] }> {
  const updated: TodoAlpha4[] = [];
  const failed: BulkFailure[] = [];
  for (const item of items) {
    await applyBulkItem(db, item, updated, failed);
  }
  return { updated, failed };
}
