/**
 * Session composition for the ordito durable assistant sidebar.
 *
 * Reuses the framework-agnostic controllers under components/assistant/
 * unchanged: the browser client (JWT in HTTP headers, never in SSE URLs),
 * the account-scoped pending store, and the session that composes
 * presentation state, history, transport, and submission. Replaces the React
 * `useAssistantSession` hook: the session lifecycle binds to the sidebar
 * mount (start on open, stop on close) instead of a component effect.
 */

import { batch, signal, type Signal } from '@orditojs/core';

import { createAssistantBrowserClient } from '../../../components/assistant/assistant_api';
import { createAssistantPendingStore } from '../../../components/assistant/assistant_pending';
import { createAssistantSession } from '../../../components/assistant/assistant_session';
import {
  AssistantClientError,
  type AssistantPendingStore,
  type AssistantSession,
  type AssistantSnapshot,
} from '../../../components/assistant/assistant_types';

/** Account-scoped inputs for one durable assistant session. */
export interface DurableSessionOptions {
  /** The authenticated account username (scopes pending records). */
  readonly username: string;
  /** The current JWT, sent in Authorization headers only. */
  readonly token: string;
  /** Storage seam for pending records; defaults to window.localStorage. */
  readonly storage?: Storage;
}

/** A store whose every access fails closed as 'storage'. */
function unavailableStore(): AssistantPendingStore {
  const unavailable = (): never => {
    throw new AssistantClientError('storage');
  };
  return { read: unavailable, write: unavailable, clear: unavailable };
}

/** Builds the pending store; unavailable browser storage fails closed. */
function resolveStore(username: string, storage: Storage | undefined): AssistantPendingStore {
  try {
    return createAssistantPendingStore(username, storage ?? window.localStorage);
  } catch {
    return unavailableStore();
  }
}

/**
 * Creates the account-scoped session: browser client, pending store, and
 * the composed session controllers.
 *
 * @param options the account-scoped inputs
 * @return the assistant session
 */
export function createDurableAssistantSession(options: DurableSessionOptions): AssistantSession {
  return createAssistantSession({
    username: options.username,
    client: createAssistantBrowserClient({ username: options.username, token: options.token }),
    pendingStore: resolveStore(options.username, options.storage),
  });
}

/** The session snapshot bridged onto the ordito signal graph. */
export interface SnapshotSource {
  /** Reactive snapshot; re-read on every session notification. */
  readonly value: Signal<AssistantSnapshot>;
  /** Unsubscribes from the session store. */
  dispose(): void;
}

/**
 * Bridges the session's external-store notifications into one signal.
 *
 * @param session the assistant session to observe
 * @return the signal-backed snapshot source
 */
export function createSnapshotSource(session: AssistantSession): SnapshotSource {
  const value = signal<AssistantSnapshot>(session.getSnapshot());
  const unsubscribe = session.subscribe(() => {
    batch(() => value.set(session.getSnapshot()));
  });
  return { value, dispose: unsubscribe };
}
