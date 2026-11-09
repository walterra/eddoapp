import { createEnv, createUserRegistry, getUserDatabaseName } from '@eddo/core-server';
import type { UserRegistryEntry } from '@eddo/core-shared';
import nano from 'nano';
import { setTimeout } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import {
  acquireYoutubeImportLock,
  type YoutubeImportLock,
  type YoutubeImportLockDocument,
} from './import_lock';
import { planYoutubeImport } from './import_plan';
import {
  createYoutubeImportStore,
  type YoutubeImportDocument,
  type YoutubeImportStore,
} from './import_store';
import { YoutubeImportError, type YoutubeImportData, type YoutubeImportPlan } from './import_types';
import { readYoutubeTakeoutZip } from './takeout_zip';

interface ImportArguments {
  archive: string;
  email?: string;
  username?: string;
  ownerChannel: string;
  apply: boolean;
}
interface ImportRuntime {
  user: UserRegistryEntry;
  store: YoutubeImportStore;
  acquire(): Promise<YoutubeImportLock>;
  setLock(lock: YoutubeImportLock): void;
}

/** Requires explicit source and account selection; defaults to a read-only import preview. */
function argumentsFromCommand(): ImportArguments {
  const { values } = parseArgs({
    options: {
      archive: { type: 'string' },
      email: { type: 'string' },
      username: { type: 'string' },
      'owner-channel': { type: 'string' },
      apply: { type: 'boolean' },
      'dry-run': { type: 'boolean' },
    },
  });
  if (
    !values.archive ||
    Boolean(values.email) === Boolean(values.username) ||
    !values['owner-channel'] ||
    (values.apply && values['dry-run'])
  ) {
    throw new YoutubeImportError(
      'Use --archive <zip> (--username <Eddo username> | --email <Eddo email>) --owner-channel <personal channel ID> [--apply | --dry-run]',
    );
  }
  return {
    archive: values.archive,
    email: values.email,
    username: values.username,
    ownerChannel: values['owner-channel'],
    apply: values.apply ?? false,
  };
}

/** Checks account state and database identity before constructing a scoped import store. */
async function createRuntime(args: ImportArguments): Promise<ImportRuntime> {
  const env = createEnv();
  const registry = createUserRegistry(env.COUCHDB_URL, env);
  const findAccount = (): Promise<UserRegistryEntry | null> =>
    args.username ? registry.findByUsername(args.username) : registry.findByEmail(args.email!);
  const user = await findAccount();
  if (!user || user.status !== 'active' || !user.permissions.includes('write'))
    throw new YoutubeImportError(
      'Target must identify an active Eddo account with write permission',
    );
  if (user.database_name !== getUserDatabaseName(env, user.username))
    throw new YoutubeImportError('Account database identity does not match configuration');
  const couch = nano(env.COUCHDB_URL);
  let lock: YoutubeImportLock | undefined;
  const store = createYoutubeImportStore({
    db: couch.db.use<YoutubeImportDocument>(user.database_name),
    async authorize() {
      const current = await findAccount();
      if (
        !current ||
        current._id !== user._id ||
        current.status !== 'active' ||
        current.database_name !== user.database_name ||
        !current.permissions.includes('write')
      )
        throw new YoutubeImportError('Account authorization changed; import stopped');
      if (!lock) throw new YoutubeImportError('Import lock is required for writes');
      await lock.assertOwned();
    },
    pause: () => setTimeout(100),
    progress: (summary) => {
      console.log(JSON.stringify({ status: 'importing', ...summary }));
    },
  });
  return {
    user,
    store,
    acquire: () =>
      acquireYoutubeImportLock(couch.db.use<YoutubeImportLockDocument>(user.database_name)),
    setLock: (value) => {
      lock = value;
    },
  };
}

/** Plans from current storage so resumed runs preserve edits and skip completed work. */
async function prepare(
  runtime: ImportRuntime,
  data: YoutubeImportData,
): Promise<YoutubeImportPlan> {
  const existing = await runtime.store.findTodos(data.events.map((event) => event.externalId));
  const plan = planYoutubeImport(data, existing);
  await runtime.store.preflight(plan);
  console.log(
    JSON.stringify({
      status: 'plan',
      account: runtime.user.username,
      database: runtime.user.database_name,
      sourceId: data.source._id,
      ownerChannelId: data.source.ownerChannelId,
      records: data.source.records,
      skipped: data.source.skipped,
      watchEvents: plan.events.length,
      uniqueVideos: new Set(data.events.map((event) => event.videoId)).size,
      newTodos: plan.todos.filter((todo) => !todo._rev).length,
      updatedTodos: plan.todos.filter((todo) => todo._rev).length,
      unchangedTodos: plan.unchangedVideos,
      firstWatched: plan.events
        .map((event) => event.watchedAt)
        .sort()
        .at(0),
      lastWatched: plan.events
        .map((event) => event.watchedAt)
        .sort()
        .at(-1),
      externalProviderCalls: 0,
    }),
  );
  return plan;
}

/** Runs a metadata-only import; no Jina, Google export, or model clients are invoked. */
async function main(): Promise<void> {
  const args = argumentsFromCommand();
  const data = await readYoutubeTakeoutZip(args.archive, args.ownerChannel);
  const runtime = await createRuntime(args);
  if (!args.apply) {
    await prepare(runtime, data);
    console.log('status: dry-run complete; no import documents written');
    return;
  }
  const lock = await runtime.acquire();
  runtime.setLock(lock);
  try {
    const plan = await prepare(runtime, data);
    const summary = await runtime.store.apply(plan);
    console.log(JSON.stringify({ status: 'completed', ...summary, externalProviderCalls: 0 }));
  } finally {
    await lock.release();
  }
}

void main().catch((error: unknown) => {
  const message =
    error instanceof YoutubeImportError
      ? error.message
      : 'Import failed; inspect configuration or storage availability. Provider credentials and raw errors are withheld.';
  console.error(`error: ${message}`);
  process.exitCode = 1;
});
