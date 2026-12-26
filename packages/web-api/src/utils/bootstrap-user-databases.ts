/**
 * Startup pass: re-runs the idempotent user database setup for every active
 * user in the user registry. Ensures existing users get the design documents
 * and Mango indexes that the browser used to create (setupUserDatabase is
 * idempotent: it skips unchanged design documents and existing indexes).
 */
import { createEnv, createUserRegistry, type UserRegistryEntry } from '@eddo/core-server';

import { logger } from './logger';
import { setupUserDatabase } from './setup-user-db';

/** Injectable dependencies for testing */
export interface BootstrapUserDatabasesOptions {
  /** User setup function (defaults to setupUserDatabase) */
  setupUserDatabase?: (username: string) => Promise<void>;
  /** Active user listing (defaults to the user registry) */
  listActiveUsers?: () => Promise<UserRegistryEntry[]>;
}

/** Outcome summary of one bootstrap pass */
export interface BootstrapUserDatabasesResult {
  /** Total active users processed */
  total: number;
  /** Users whose setup succeeded */
  succeeded: number;
  /** Users whose setup failed (non-fatal, logged) */
  failed: number;
}

/** Lists active users from the user registry */
async function listActiveUsersFromRegistry(): Promise<UserRegistryEntry[]> {
  const env = createEnv();
  const userRegistry = createUserRegistry(env.COUCHDB_URL, env);
  const users = await userRegistry.list();
  return users.filter((user) => user.status === 'active');
}

/** Runs setup sequentially per user; errors are logged and skipped */
async function bootstrapUsers(
  users: UserRegistryEntry[],
  setup: (username: string) => Promise<void>,
): Promise<BootstrapUserDatabasesResult> {
  const result: BootstrapUserDatabasesResult = { total: users.length, succeeded: 0, failed: 0 };
  for (const user of users) {
    try {
      await setup(user.username);
      result.succeeded += 1;
    } catch (error) {
      result.failed += 1;
      logger.error({ error, username: user.username }, 'User database bootstrap failed');
    }
  }
  logger.info(result, 'User database bootstrap finished');
  return result;
}

/**
 * Creates the startup bootstrap function.
 *
 * Fetches all active users from the registry and runs the idempotent
 * setupUserDatabase pass sequentially to avoid load spikes.
 *
 * @return async function returning a per-run result summary
 */
export function createBootstrapUserDatabases(
  options: BootstrapUserDatabasesOptions = {},
): () => Promise<BootstrapUserDatabasesResult> {
  const listActiveUsers = options.listActiveUsers ?? listActiveUsersFromRegistry;
  const setup = options.setupUserDatabase ?? setupUserDatabase;
  return async (): Promise<BootstrapUserDatabasesResult> => {
    logger.info('Starting user database bootstrap');
    const users = await listActiveUsers();
    return bootstrapUsers(users, setup);
  };
}
