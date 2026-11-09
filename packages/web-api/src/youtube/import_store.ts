import { migrateTodo, type TodoAlpha4 } from '@eddo/core-shared';
import type { DocumentScope } from 'nano';

import {
  YoutubeImportError,
  type YoutubeEventDocument,
  type YoutubeHistorySource,
  type YoutubeImportPlan,
  type YoutubeImportTodo,
} from './import_types';

type ImmutableDocument = YoutubeEventDocument | YoutubeHistorySource;
export type YoutubeImportDocument = YoutubeImportTodo | ImmutableDocument;
export interface YoutubeImportSummary {
  sourceCreated: number;
  eventsCreated: number;
  eventsExisting: number;
  todosWritten: number;
}
export interface YoutubeImportStore {
  findTodos(externalIds: readonly string[]): Promise<TodoAlpha4[]>;
  preflight(plan: YoutubeImportPlan): Promise<void>;
  apply(plan: YoutubeImportPlan): Promise<YoutubeImportSummary>;
}
export interface ImportStoreOptions {
  db: DocumentScope<YoutubeImportDocument>;
  authorize(): Promise<void>;
  progress?(summary: YoutubeImportSummary): void;
  pause?(): Promise<void>;
}

/** Splits writes into small serial batches to bound database and changes-feed load. */
function batches<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let offset = 0; offset < items.length; offset += 100)
    result.push(items.slice(offset, offset + 100));
  return result;
}

/** Queries external IDs through the existing index, including migrated legacy todos. */
async function findTodos(
  db: ImportStoreOptions['db'],
  externalIds: readonly string[],
): Promise<TodoAlpha4[]> {
  const todos: TodoAlpha4[] = [];
  for (const group of batches([...new Set(externalIds)])) {
    let bookmark: string | undefined;
    for (let page = 0; page < 1000; page++) {
      const result = await db.find({
        selector: {
          externalId: { $in: group },
          version: { $in: ['alpha1', 'alpha2', 'alpha3', 'alpha4'] },
        },
        use_index: 'externalId-index',
        limit: 200,
        bookmark,
      });
      todos.push(...result.docs.map((doc) => migrateTodo(doc)));
      if (result.docs.length === 0 || result.bookmark === bookmark) break;
      if (page === 999) throw new YoutubeImportError('Existing todo query exceeds page limit');
      bookmark = result.bookmark;
    }
  }
  return todos;
}

/** Rejects ID collisions and tombstones before any import document is written. */
async function preflight(db: ImportStoreOptions['db'], plan: YoutubeImportPlan): Promise<void> {
  for (const group of batches(plan.todos.filter((todo) => !todo._rev))) {
    const result = await db.fetch({ keys: group.map((todo) => todo._id) });
    if (result.rows.some((row) => !('error' in row))) {
      throw new YoutubeImportError(
        'A planned todo ID already exists or was deleted; no import writes started',
      );
    }
  }
}

/** Persists a batch and fails on every per-document error instead of hiding partial writes. */
async function writeBatch(
  options: ImportStoreOptions,
  docs: readonly YoutubeImportDocument[],
): Promise<void> {
  await options.authorize();
  const responses = await options.db.bulk({ docs: [...docs] });
  if (responses.length !== docs.length || responses.some((response) => 'error' in response)) {
    throw new YoutubeImportError(
      'Import encountered a storage conflict or failure; completed batches remain resumable',
    );
  }
  await options.pause?.();
}

/** Checks immutable identity without comparing attachment stubs with uploaded bytes. */
function sameImmutable(actual: YoutubeImportDocument, expected: ImmutableDocument): boolean {
  if (actual.version === 'youtube_history_source_alpha1' && expected.version === actual.version) {
    return actual.sha256 === expected.sha256 && actual.ownerChannelId === expected.ownerChannelId;
  }
  if (actual.version === 'youtube_watch_event_alpha1' && expected.version === actual.version) {
    return (
      actual.eventId === expected.eventId &&
      actual.videoId === expected.videoId &&
      actual.watchedAt === expected.watchedAt
    );
  }
  return false;
}

/** Creates immutable sources and watch events without rewriting existing records. */
async function writeImmutable(
  options: ImportStoreOptions,
  docs: readonly ImmutableDocument[],
): Promise<number> {
  const existing = await options.db.fetch({ keys: docs.map((doc) => doc._id) });
  const byId = new Map(docs.map((doc) => [doc._id, doc]));
  const missing: YoutubeImportDocument[] = [];
  for (const row of existing.rows) {
    const expected = byId.get(row.key)!;
    if ('error' in row) {
      if (row.error !== 'not_found') throw new YoutubeImportError('Archive lookup failed');
      missing.push(expected);
    } else if (!row.doc || !sameImmutable(row.doc, expected)) {
      throw new YoutubeImportError('Archived document identity mismatch or deletion');
    }
  }
  if (missing.length) await writeBatch(options, missing);
  return missing.length;
}

/** Archives source and events before todos; deterministic IDs make interrupted runs resumable. */
async function apply(
  options: ImportStoreOptions,
  plan: YoutubeImportPlan,
): Promise<YoutubeImportSummary> {
  await options.authorize();
  await preflight(options.db, plan);
  const summary: YoutubeImportSummary = {
    sourceCreated: 0,
    eventsCreated: 0,
    eventsExisting: 0,
    todosWritten: 0,
  };
  summary.sourceCreated = await writeImmutable(options, [plan.source]);
  for (const group of batches(plan.events)) {
    const created = await writeImmutable(options, group);
    summary.eventsCreated += created;
    summary.eventsExisting += group.length - created;
  }
  for (const group of batches(plan.todos)) {
    await writeBatch(options, group);
    summary.todosWritten += group.length;
    options.progress?.({ ...summary });
  }
  return summary;
}

/** Creates bounded, dependency-injected persistence for a single account database. */
export function createYoutubeImportStore(options: ImportStoreOptions): YoutubeImportStore {
  return {
    findTodos: (ids) => findTodos(options.db, ids),
    preflight: (plan) => preflight(options.db, plan),
    apply: (plan) => apply(options, plan),
  };
}
