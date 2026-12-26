/**
 * Server-Sent Events stream for user database changes.
 *
 * Tails the user database _changes feed (since 'now', no doc bodies) via
 * nano's changes reader and emits one SSE event per change. A comment
 * heartbeat keeps proxies alive. The feed is cancelled on client disconnect.
 * Auth is handled by the app-wide JWT middleware (?token= query param is
 * rewritten to an Authorization header before this route runs).
 */
import { EventEmitter } from 'events';

import { Hono } from 'hono';
import { type SSEStreamingApi, streamSSE } from 'hono/streaming';
import nano from 'nano';

import { config } from '../config';
import { getUserDatabaseContext, userDatabaseMiddleware } from '../middleware/user-db';
import { logger, withSpan } from '../utils/logger';

/** Heartbeat interval for the SSE stream (ms) */
export const CHANGES_HEARTBEAT_INTERVAL_MS = 15_000;

/** A change as emitted on the SSE stream */
interface ChangesFeedChange {
  id: string;
  changes: Array<{ rev: string }>;
}

/** Writer abstraction over the SSE stream, serialized to avoid interleaved writes */
interface ChangesFeedWriter {
  writeChange(change: ChangesFeedChange): Promise<void>;
  writeHeartbeat(): Promise<void>;
  sleep(ms: number): Promise<void>;
}

/** Nano changes reader scope for the user database */
interface ChangesFeedReader {
  start(options: { since: string; includeDocs: boolean }): EventEmitter;
  stop(): void;
}

/** Options for the changes stream routes factory */
export interface ChangesStreamRouteOptions {
  /** Heartbeat interval override in milliseconds (tests use a short interval) */
  heartbeatIntervalMs?: number;
}

/** Normalizes a raw changes-feed entry into the SSE payload shape */
function normalizeChange(change: unknown): ChangesFeedChange | null {
  if (!change || typeof change !== 'object') return null;
  const candidate = change as { id?: unknown; changes?: unknown };
  if (typeof candidate.id !== 'string' || !Array.isArray(candidate.changes)) return null;
  const changes = candidate.changes
    .map((entry) =>
      entry && typeof entry === 'object' ? (entry as { rev?: unknown }).rev : undefined,
    )
    .filter((rev): rev is string => typeof rev === 'string')
    .map((rev) => ({ rev }));
  return { id: candidate.id, changes };
}

/** Serializes writes to the SSE stream so events and heartbeats never interleave */
function createStreamWriter(stream: SSEStreamingApi): ChangesFeedWriter {
  let chain: Promise<unknown> = Promise.resolve();
  const enqueue = (action: () => Promise<unknown>): Promise<void> => {
    chain = chain.then(action, action);
    return chain.then(() => undefined);
  };
  return {
    writeChange: (change) =>
      enqueue(() =>
        stream.writeSSE({ data: JSON.stringify({ id: change.id, changes: change.changes }) }),
      ),
    writeHeartbeat: () => enqueue(() => stream.write(': ping\n\n')),
    sleep: async (ms) => {
      await stream.sleep(ms);
    },
  };
}

/** Creates the nano-backed changes reader for a user database */
function createUserChangesReader(databaseName: string): ChangesFeedReader {
  const scope = nano(config.couchdb.url).db.use<Record<string, unknown>>(databaseName);
  return {
    start: (options) => scope.changesReader.start({ ...options }),
    stop: () => scope.changesReader.stop(),
  };
}

/**
 * Tails the user database changes feed and writes SSE events until the
 * client disconnects or an unrecoverable feed error occurs.
 */
async function tailChangesFeed(
  stream: SSEStreamingApi,
  reader: ChangesFeedReader,
  heartbeatIntervalMs: number,
): Promise<void> {
  const writer = createStreamWriter(stream);
  let connected = true;
  stream.onAbort(() => {
    connected = false;
    reader.stop();
    logger.debug('SSE changes client disconnected');
  });

  const emitter = reader.start({ since: 'now', includeDocs: false });
  emitter.on('change', (rawChange: unknown) => {
    if (!connected) return;
    const change = normalizeChange(rawChange);
    if (change) void writer.writeChange(change);
  });
  emitter.on('error', (error: unknown) => {
    logger.error({ error }, 'SSE changes feed error');
  });

  while (connected) {
    await writer.sleep(heartbeatIntervalMs);
    if (!connected) break;
    await writer.writeHeartbeat();
  }
}

/** Creates the changes stream routes with the given options */
export function createChangesStreamRoutes(options: ChangesStreamRouteOptions = {}): Hono {
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? CHANGES_HEARTBEAT_INTERVAL_MS;
  const app = new Hono();

  app.use('/*', userDatabaseMiddleware);

  app.get('/', async (c) =>
    withSpan(
      'changes_stream_open',
      { 'db.system': 'couchdb', 'db.operation': 'tail_changes' },
      (span) => {
        const context = getUserDatabaseContext(c);
        span.setAttribute('user.name', context.username);
        span.setAttribute('db.name', context.userDatabaseName);
        const reader = createUserChangesReader(context.userDatabaseName);
        return streamSSE(c, (stream) => tailChangesFeed(stream, reader, heartbeatIntervalMs));
      },
    ),
  );

  return app;
}

/** Default changes stream routes instance mounted at /api/changes */
export const changesStreamRoutes = createChangesStreamRoutes();
