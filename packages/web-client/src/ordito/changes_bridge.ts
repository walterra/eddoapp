/**
 * Bridges the server changes stream into ordito resource invalidation.
 *
 * Opens the /api/changes SSE feed via ordito's eventStream and invalidates
 * every cached resource whose key starts with the given prefix on each
 * change event. The React app's use_database_changes hook plays the same
 * role for the React-facing cache; this is the ordito-side equivalent.
 */

import { eventStream, invalidateResources, type EventStreamHandle } from '@orditojs/core';

import { getAuthToken } from '../api/http';

/** Default resource-key prefix invalidated by todo change events. */
export const TODOS_KEY_PREFIX = ['todos'] as const;

/** Handlers wired into the changes stream. */
export interface ChangesBridgeOptions {
  /** Resource-key prefixes invalidated on every change event. */
  prefixes?: ReadonlyArray<readonly string[]>;
  /** Called after each successful invalidation round, with the event count. */
  onChange?: (eventCount: number) => void;
}

/** Result of starting the bridge. */
export interface ChangesBridge {
  /** Closes the stream connection. Idempotent. */
  close(): () => void;
}

/** Builds the changes-feed URL, attaching the auth token like the React client. */
function changesUrl(): string {
  const token = getAuthToken();
  return token ? `/api/changes?token=${encodeURIComponent(token)}` : '/api/changes';
}

/**
 * Starts invalidating cached resources from the server changes feed.
 *
 * @param options bridge configuration
 * @return handle whose close() tears the connection down
 */
export function startChangesBridge(options: ChangesBridgeOptions = {}): ChangesBridge {
  const prefixes = options.prefixes ?? [TODOS_KEY_PREFIX];
  let eventCount = 0;

  const handlePromise: Promise<EventStreamHandle | undefined> = eventStream(
    changesUrl(),
    {
      onEvent: () => {
        eventCount += 1;
        for (const prefix of prefixes) invalidateResources(prefix);
        options.onChange?.(eventCount);
      },
      onerror: (error) => {
        console.error('ordito changes bridge stream error:', error);
      },
    },
    { headers: { Accept: 'text/event-stream' } },
  ).then(
    (handle): EventStreamHandle | undefined => handle,
    (error: unknown) => {
      console.error('ordito changes bridge failed to open:', error);
      return undefined;
    },
  );

  let closed = false;
  void handlePromise.then((handle: EventStreamHandle | undefined) => {
    if (closed) handle?.close();
  });

  return {
    close: () => {
      closed = true;
      void handlePromise.then((handle) => handle?.close());
      return () => undefined;
    },
  };
}
