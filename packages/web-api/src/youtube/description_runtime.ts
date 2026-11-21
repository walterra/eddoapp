import { createEnv, createUserRegistry, getUserDatabaseName } from '@eddo/core-server';
import type { TodoAlpha4 } from '@eddo/core-shared';
import nano from 'nano';

import type { YoutubeDescriptionCapture } from './description_enrichment';
import type { DescriptionJobDependencies, YoutubeDescriptionJob } from './description_job';
import { readYoutubeDescription } from './description_reader';
import {
  acquireYoutubeImportLock,
  type YoutubeImportLock,
  type YoutubeImportLockDocument,
} from './import_lock';
import { YoutubeImportError } from './import_types';

export type DescriptionDocument = TodoAlpha4 | YoutubeDescriptionCapture | YoutubeDescriptionJob;
export interface DescriptionRuntime {
  username: string;
  deps: DescriptionJobDependencies;
  acquire(): Promise<YoutubeImportLock>;
  setLock(lock: YoutubeImportLock): void;
  getJob(id: string): Promise<YoutubeDescriptionJob | undefined>;
  getTodos(ids: string[]): Promise<TodoAlpha4[]>;
}

/** Recognizes HTTP codes without exposing raw database or provider diagnostics. */
function statusCode(error: unknown): number | undefined {
  return error &&
    typeof error === 'object' &&
    'statusCode' in error &&
    typeof error.statusCode === 'number'
    ? error.statusCode
    : undefined;
}

/** Wires enrichment to one currently authorized account and an exclusive maintenance lease. */
export async function createDescriptionRuntime(
  username: string,
  key: string,
): Promise<DescriptionRuntime> {
  const env = createEnv();
  const registry = createUserRegistry(env.COUCHDB_URL, env);
  const user = await registry.findByUsername(username);
  if (!user || user.status !== 'active' || !user.permissions.includes('write'))
    throw new YoutubeImportError('Active writable target account required');
  if (user.database_name !== getUserDatabaseName(env, user.username))
    throw new YoutubeImportError('Target database identity mismatch');
  const couch = nano(env.COUCHDB_URL);
  const db = couch.db.use<DescriptionDocument>(user.database_name);
  let lock: YoutubeImportLock | undefined;
  const authorize = async (): Promise<void> => {
    const current = await registry.findByUsername(username);
    if (
      !current ||
      current._id !== user._id ||
      current.status !== 'active' ||
      !current.permissions.includes('write') ||
      current.database_name !== user.database_name
    )
      throw new YoutubeImportError('Account authorization changed');
    if (!lock) throw new YoutubeImportError('Maintenance lock required');
    await lock.assertOwned();
  };
  const deps = runtimeDependencies(db, authorize, key);
  return {
    username,
    deps,
    acquire: () =>
      acquireYoutubeImportLock(couch.db.use<YoutubeImportLockDocument>(user.database_name)),
    setLock: (value) => {
      lock = value;
    },
    getJob: (id) => getJob(db, id),
    getTodos: (ids) => getTodos(db, ids),
  };
}

/** Reads only explicitly selected todo IDs through the primary index. */
async function getTodos(
  db: nano.DocumentScope<DescriptionDocument>,
  ids: string[],
): Promise<TodoAlpha4[]> {
  const todos: TodoAlpha4[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await db.fetch({ keys: ids.slice(i, i + 100) });
    for (const row of rows.rows) {
      if ('error' in row || !row.doc || row.doc.version !== 'alpha4')
        throw new YoutubeImportError('Selected archive todo is missing');
      todos.push(row.doc);
    }
  }
  return todos;
}

/** Loads resumable job state without treating outages as missing jobs. */
async function getJob(
  db: nano.DocumentScope<DescriptionDocument>,
  id: string,
): Promise<YoutubeDescriptionJob | undefined> {
  try {
    const doc = await db.get(id);
    if (doc.version !== 'youtube_description_job_alpha1')
      throw new YoutubeImportError('Job identity mismatch');
    return doc;
  } catch (error) {
    if (statusCode(error) === 404) return undefined;
    throw error;
  }
}

/** Creates account-scoped operations that revalidate before every persisted side effect. */
function runtimeDependencies(
  db: nano.DocumentScope<DescriptionDocument>,
  authorize: DescriptionJobDependencies['authorize'],
  key: string,
): DescriptionJobDependencies {
  return {
    authorize,
    getTodo: async (id) => {
      try {
        const doc = await db.get(id);
        if (doc.version !== 'alpha4') throw new YoutubeImportError('Todo version mismatch');
        return doc;
      } catch (error) {
        if (statusCode(error) === 404) return null;
        throw error;
      }
    },
    saveTodo: (todo) => saveTodo(db, todo, authorize),
    saveJob: async (job) => {
      await authorize();
      job._rev = (await db.insert(job)).rev;
    },
    saveCapture: (capture) => saveCapture(db, capture, authorize),
    getCapture: async (id) => {
      const doc = await db.get(id);
      if (doc.version !== 'youtube_video_capture_alpha1')
        throw new YoutubeImportError('Capture version mismatch');
      return doc;
    },
    read: async (id) => {
      await authorize();
      return readYoutubeDescription(id, key);
    },
    pause: async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
    },
    progress: (job) => console.log(JSON.stringify(descriptionJobSummary(job))),
  };
}

/** Preserves concurrent edits instead of retrying stale todo updates. */
async function saveTodo(
  db: nano.DocumentScope<DescriptionDocument>,
  todo: TodoAlpha4,
  authorize: DescriptionJobDependencies['authorize'],
): Promise<boolean> {
  await authorize();
  try {
    await db.insert(todo);
    return true;
  } catch (error) {
    if (statusCode(error) === 409) return false;
    throw error;
  }
}

/** Archives immutable raw extraction separately from the description applied to a todo. */
async function saveCapture(
  db: nano.DocumentScope<DescriptionDocument>,
  capture: YoutubeDescriptionCapture,
  authorize: DescriptionJobDependencies['authorize'],
): Promise<void> {
  await authorize();
  try {
    const existing = await db.get(capture._id);
    if (
      existing.version !== capture.version ||
      existing.videoId !== capture.videoId ||
      existing.rawMarkdown !== capture.rawMarkdown
    )
      throw new YoutubeImportError('Capture identity mismatch');
  } catch (error) {
    if (statusCode(error) !== 404) throw error;
    await db.insert(capture);
  }
}

/** Reports bounded counts and usage, never credentials or retrieved content. */
export function descriptionJobSummary(job: YoutubeDescriptionJob): Record<string, unknown> {
  const counts: Record<string, number> = {};
  for (const result of Object.values(job.results))
    counts[result.status] = (counts[result.status] ?? 0) + 1;
  return {
    status: job.state,
    month: job.month,
    timezone: job.timezone,
    totalVideos: job.targets.length,
    accountedTokens: job.accountedTokens,
    reportedTokens: job.reportedTokens,
    tokenBudget: job.tokenBudget,
    requestCount: job.requestCount,
    results: counts,
  };
}
