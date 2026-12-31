/**
 * Bridges the server changes stream into ordito resource invalidation.
 *
 * One shared /api/changes SSE connection serves every startChangesBridge()
 * subscriber: the app-shell runtime bridge and each board mount register as
 * consumers, and the first subscriber opens the single stream. Re-mounting
 * views never opens a second connection — the close a drained consumer set
 * schedules defers one microtask, so synchronous re-mounts (island re-keys,
 * StrictMode double mounts) reuse the live stream — so the browser's
 * per-host socket pool cannot saturate (Chrome caps six sockets per host;
 * leaked SSE connections starve /api/todos fetches into permanent
 * "pending").
 *
 * Change events invalidate immediately, and a key whose fetch is already
 * inflight is skipped, so invalidation never cancels a still-valid fetch
 * (ordito's refresh() would abort it and re-issue the request) and a burst
 * of events cannot re-issue requests for a key that is still fetching.
 * The stream reconnects with capped exponential backoff — one pending
 * attempt at a time — and revalidates cached resources after a dropped
 * connection to pick up missed events.
 */

import {
  eventStream,
  invalidateResource,
  listResourceKeys,
  type EventStreamHandle,
} from '@orditojs/core';

import { getAuthToken } from '../api/http';
import { isKeyFetching } from './fetch_tracker';

/** Default resource-key prefix invalidated by todo change events. */
export const TODOS_KEY_PREFIX = ['todos'] as const;

/** First reconnect delay (ms); doubles per failure up to the cap. */
const RECONNECT_BASE_MS = 1000;

/** Ceiling for the reconnect backoff (ms). */
const RECONNECT_MAX_MS = 15_000;

/** Segment separator used to dedupe prefix requests (matches ordito keys). */
const KEY_SEPARATOR = '\u001f';

/** Handlers wired into the changes stream. */
export interface ChangesBridgeOptions {
  /** Resource-key prefixes invalidated on every change event. */
  prefixes?: ReadonlyArray<readonly string[]>;
  /** Called after each change event, with the cumulative event count. */
  onChange?: (eventCount: number) => void;
}

/** Result of starting the bridge. */
export interface ChangesBridge {
  /** Unregisters the consumer; the shared stream closes with the last one. Idempotent. */
  close(): () => void;
}

/** One registered consumer of the shared stream. */
interface Consumer {
  prefixes: ReadonlyArray<readonly string[]>;
  onChange?: (eventCount: number) => void;
}

const consumers: Consumer[] = [];

/** Cumulative change events on the shared stream; reset when the last consumer leaves. */
let eventCount = 0;

/** Live stream handle; undefined while connecting or disconnected. */
let handle: EventStreamHandle | undefined;

/** True while a connection attempt is pending (never two at once). */
let connecting = false;

/** True once the stream is open at least once; distinguishes first open from reconnects. */
let everOpened = false;

/** True while a drained-consumer close waits for a microtask (cancellable by re-subscribe). */
let closeScheduled = false;

let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let backoffMs = RECONNECT_BASE_MS;

/** Builds the changes-feed URL, attaching the auth token like the React client. */
function changesUrl(): string {
  const token = getAuthToken();
  return token ? `/api/changes?token=${encodeURIComponent(token)}` : '/api/changes';
}

/** Invalidates every matching key that has no inflight fetch. */
function invalidatePrefix(prefix: readonly string[]): void {
  for (const key of listResourceKeys(prefix)) {
    // Skip keys whose fetch is already inflight: that request is still
    // valid and must not be aborted and re-issued.
    if (isKeyFetching(key)) continue;
    invalidateResource(key);
  }
}

/** Runs one invalidation round across all consumers' prefixes. */
function invalidateOneRound(): void {
  const seen = new Set<string>();
  for (const consumer of consumers) {
    for (const prefix of consumer.prefixes) {
      const marker = prefix.join(KEY_SEPARATOR);
      if (seen.has(marker)) continue;
      seen.add(marker);
      invalidatePrefix(prefix);
    }
  }
}

/** Dispatches one change event to consumers and runs the invalidation round. */
function dispatchEvent(): void {
  eventCount += 1;
  for (const consumer of [...consumers]) consumer.onChange?.(eventCount);
  invalidateOneRound();
}

/** Tears the live handle down without touching consumer bookkeeping. */
function dropHandle(): void {
  handle?.close();
  handle = undefined;
}

/** Opens the shared stream unless one is live, connecting, or unsubscribed. */
function connect(): void {
  if (connecting || handle !== undefined) return;
  connecting = true;
  void eventStream(
    changesUrl(),
    {
      onopen: () => {
        backoffMs = RECONNECT_BASE_MS;
        // A reconnect may have missed events; revalidate cached resources
        // so the board catches up on whatever changed while disconnected.
        if (everOpened) invalidateOneRound();
      },
      onEvent: (): void => dispatchEvent(),
      onerror: (error) => {
        console.error('ordito changes bridge stream error:', error);
        connecting = false;
        dropHandle();
        scheduleReconnect();
      },
    },
    { headers: { Accept: 'text/event-stream' } },
  ).then(
    (opened: EventStreamHandle): void => {
      connecting = false;
      if (consumers.length === 0) {
        opened.close();
        return;
      }
      handle = opened;
      everOpened = true;
    },
    (error: unknown): void => {
      console.error('ordito changes bridge failed to open:', error);
      connecting = false;
      scheduleReconnect();
    },
  );
}

/** Schedules one reconnect attempt with capped exponential backoff. */
function scheduleReconnect(): void {
  if (consumers.length === 0 || reconnectTimer !== undefined) return;
  const delay = backoffMs;
  backoffMs = Math.min(backoffMs * 2, RECONNECT_MAX_MS);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    connect();
  }, delay);
}

/** Stops the shared stream, timers, and counters after the last consumer leaves. */
function closeStreamNow(): void {
  everOpened = false;
  eventCount = 0;
  backoffMs = RECONNECT_BASE_MS;
  if (reconnectTimer !== undefined) {
    clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
  }
  connecting = false;
  dropHandle();
}

/**
 * Schedules the teardown after the last consumer leaves.
 *
 * The close defers one microtask so synchronous re-subscribes (island
 * re-keys, StrictMode double mounts) reuse the live stream instead of
 * closing and reopening it; the microtask re-checks the consumer count.
 */
function scheduleClose(): void {
  if (closeScheduled) return;
  closeScheduled = true;
  queueMicrotask(() => {
    closeScheduled = false;
    if (consumers.length === 0) closeStreamNow();
  });
}

/**
 * Registers a consumer of the shared changes stream.
 *
 * The first consumer opens the single /api/changes connection; later
 * consumers (runtime bridge, board mounts) share it. The connection closes
 * when the last consumer leaves, so repeated view mounts cannot accumulate
 * streams.
 *
 * @param options bridge configuration
 * @return handle whose close() unregisters the consumer
 */
export function startChangesBridge(options: ChangesBridgeOptions = {}): ChangesBridge {
  const consumer: Consumer = {
    prefixes: options.prefixes ?? [TODOS_KEY_PREFIX],
    onChange: options.onChange,
  };
  consumers.push(consumer);
  connect();

  let closed = false;
  return {
    close: (): (() => void) => {
      if (closed) return (): void => undefined;
      closed = true;
      const index = consumers.indexOf(consumer);
      if (index >= 0) consumers.splice(index, 1);
      if (consumers.length === 0) scheduleClose();
      return (): void => undefined;
    },
  };
}
