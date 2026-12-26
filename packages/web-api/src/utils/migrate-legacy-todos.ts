/**
 * Startup pass: migrates legacy todo documents (alpha1, alpha2, alpha3) to
 * alpha4 in every active user database using core-shared's migrateTodo.
 * Replaces the browser-side migration formerly in todo_migration.ts.
 *
 * Idempotent: migrated documents carry version alpha4 and no longer match
 * the Mango selector, so re-running migrates nothing new. Users are processed
 * sequentially; per-user errors are logged and do not abort the pass.
 */
import { createEnv, createUserRegistry, type UserRegistryEntry } from '@eddo/core-server';
import { migrateTodo } from '@eddo/core-shared';

import { logger } from './logger';

/** Mango selector versions; alpha4 documents are excluded by design */
const LEGACY_TODO_VERSIONS = ['alpha1', 'alpha2', 'alpha3'];

/** Mango page size for the migration find query */
const MIGRATION_PAGE_SIZE = 500;

/** Minimal Mango find request used by this pass */
export interface LegacyTodoFindRequest {
  selector: { version: { $in: string[] } };
  limit: number;
  bookmark?: string;
}

/** Minimal Mango find response used by this pass */
export interface LegacyTodoFindResponse {
  docs: unknown[];
  bookmark?: string;
}

/** One bulkDocs result entry (success or failure) */
export interface BulkDocResult {
  id?: string;
  rev?: string;
  error?: string;
  reason?: string;
}

/** Minimal nano database scope used by this pass (test-friendly) */
export interface LegacyTodoDatabase {
  find(request: LegacyTodoFindRequest): Promise<LegacyTodoFindResponse>;
  bulkDocs(docs: Array<Record<string, unknown>>): Promise<BulkDocResult[]>;
}

/** Injectable dependencies for testing */
export interface MigrateLegacyTodosOptions {
  /** Active user listing (defaults to the user registry) */
  listActiveUsers?: () => Promise<UserRegistryEntry[]>;
  /** User database resolution (defaults to the user registry) */
  getUserDatabase?: (username: string) => Promise<LegacyTodoDatabase>;
}

/** Outcome summary of one migration pass */
export interface MigrateLegacyTodosResult {
  /** Total active users processed */
  total: number;
  /** Users whose migration succeeded */
  succeeded: number;
  /** Users whose migration failed (non-fatal, logged) */
  failed: number;
  /** Documents migrated to alpha4 */
  migrated: number;
  /** Documents skipped because migrateTodo rejected them */
  skipped: number;
}

/** Lists active users from the user registry */
async function listActiveUsersFromRegistry(): Promise<UserRegistryEntry[]> {
  const env = createEnv();
  const userRegistry = createUserRegistry(env.COUCHDB_URL, env);
  const users = await userRegistry.list();
  return users.filter((user) => user.status === 'active');
}

/** Resolves a user database from the user registry */
async function getUserDatabaseFromRegistry(username: string): Promise<LegacyTodoDatabase> {
  const env = createEnv();
  const userRegistry = createUserRegistry(env.COUCHDB_URL, env);
  const db = userRegistry.getUserDatabase?.(username);
  if (!db) {
    throw new Error('User registry does not support user database operations');
  }
  return db as unknown as LegacyTodoDatabase;
}

/** Reads the _id of a fetched document; null when absent */
function readDocId(doc: unknown): string | null {
  if (typeof doc !== 'object' || doc === null || !('_id' in doc)) return null;
  const id = (doc as { _id: unknown })._id;
  return typeof id === 'string' ? id : null;
}

/** Migrates one document, preserving its _id and _rev for bulkDocs */
function toMigrationPayload(doc: unknown): Record<string, unknown> | null {
  const id = readDocId(doc);
  if (!id) return null;
  try {
    const migrated = migrateTodo(doc);
    const rev = (doc as { _rev?: unknown })._rev;
    return { ...migrated, _id: id, ...(typeof rev === 'string' ? { _rev: rev } : {}) };
  } catch (error) {
    logger.warn({ error, id }, 'Skipping todo with invalid shape during migration');
    return null;
  }
}

/** Builds the bulkDocs payload from a fetched page */
function buildMigrationBatch(documents: unknown[]): {
  payload: Array<Record<string, unknown>>;
  skipped: number;
} {
  const payload: Array<Record<string, unknown>> = [];
  let skipped = 0;
  for (const doc of documents) {
    const entry = toMigrationPayload(doc);
    if (entry) payload.push(entry);
    else skipped += 1;
  }
  return { payload, skipped };
}

/** Persists one batch via bulkDocs; returns the count of successful writes */
async function persistBatch(db: LegacyTodoDatabase, payload: Array<Record<string, unknown>>) {
  if (payload.length === 0) return 0;
  const results = await db.bulkDocs(payload);
  let written = 0;
  for (const result of results) {
    if (result.error) {
      logger.error({ id: result.id, error: result.error }, 'Legacy todo bulkDocs entry failed');
    } else {
      written += 1;
    }
  }
  return written;
}

/** Splits documents into fixed-size chunks for batched bulkDocs writes */
function chunked<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

/** Collects all legacy todos with bookmark pagination before any write */
async function collectLegacyTodos(db: LegacyTodoDatabase): Promise<unknown[]> {
  const collected: unknown[] = [];
  let bookmark: string | undefined;
  do {
    const page = await db.find({
      selector: { version: { $in: LEGACY_TODO_VERSIONS } },
      limit: MIGRATION_PAGE_SIZE,
      ...(bookmark ? { bookmark } : {}),
    });
    collected.push(...page.docs);
    const hasMore = page.docs.length === MIGRATION_PAGE_SIZE;
    bookmark = hasMore ? page.bookmark : undefined;
  } while (bookmark);
  return collected;
}

/** Migrates collected documents and persists them in page-sized batches */
async function writeMigratedBatches(
  db: LegacyTodoDatabase,
  documents: unknown[],
): Promise<{ migrated: number; skipped: number }> {
  let migrated = 0;
  let skipped = 0;
  for (const chunk of chunked(documents, MIGRATION_PAGE_SIZE)) {
    const batch = buildMigrationBatch(chunk);
    migrated += await persistBatch(db, batch.payload);
    skipped += batch.skipped;
  }
  return { migrated, skipped };
}

/**
 * Migrates all legacy todos of one user database.
 * Collects every matching document first (bookmark pagination), then writes:
 * mutating documents mid-pagination would skip rows, so writes come last.
 */
async function migrateUserDatabase(
  db: LegacyTodoDatabase,
): Promise<{ migrated: number; skipped: number }> {
  const documents = await collectLegacyTodos(db);
  return writeMigratedBatches(db, documents);
}

/** Migrates one user; errors propagate to the per-user handler */
async function runForUser(
  username: string,
  getUserDatabase: (username: string) => Promise<LegacyTodoDatabase>,
): Promise<{ migrated: number; skipped: number }> {
  const db = await getUserDatabase(username);
  const outcome = await migrateUserDatabase(db);
  logger.info({ username, ...outcome }, 'Legacy todo migration finished for user');
  return outcome;
}

/** Runs migration sequentially across users; per-user errors are non-fatal */
async function runMigrationForUsers(
  users: UserRegistryEntry[],
  getUserDatabase: (username: string) => Promise<LegacyTodoDatabase>,
): Promise<MigrateLegacyTodosResult> {
  const result: MigrateLegacyTodosResult = {
    total: users.length,
    succeeded: 0,
    failed: 0,
    migrated: 0,
    skipped: 0,
  };
  for (const user of users) {
    try {
      const outcome = await runForUser(user.username, getUserDatabase);
      result.succeeded += 1;
      result.migrated += outcome.migrated;
      result.skipped += outcome.skipped;
    } catch (error) {
      result.failed += 1;
      logger.error({ error, username: user.username }, 'Legacy todo migration failed for user');
    }
  }
  logger.info(result, 'Legacy todo migration finished');
  return result;
}

/**
 * Creates the legacy todo migration pass.
 *
 * Fetches all active users from the registry and migrates alpha1/alpha2/alpha3
 * todos to alpha4 sequentially with bookmark pagination. Idempotent.
 *
 * @return async function returning a per-run result summary
 */
export function createMigrateLegacyTodos(
  options: MigrateLegacyTodosOptions = {},
): () => Promise<MigrateLegacyTodosResult> {
  const listActiveUsers = options.listActiveUsers ?? listActiveUsersFromRegistry;
  const getUserDatabase = options.getUserDatabase ?? getUserDatabaseFromRegistry;
  return async (): Promise<MigrateLegacyTodosResult> => {
    logger.info('Starting legacy todo migration');
    const users = await listActiveUsers();
    return runMigrationForUsers(users, getUserDatabase);
  };
}
