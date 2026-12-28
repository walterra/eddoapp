/**
 * Test fixtures for the ordito durable assistant sidebar: fake sessions,
 * snapshot/pending/request fixtures, and auth token helpers.
 */

import { vi } from 'vitest';

import type { AssistantConversationMessageDoc, AssistantRequestStatus } from '@eddo/core-shared';

import type {
  AssistantPendingRequest,
  AssistantSession,
  AssistantSnapshot,
} from '../../../components/assistant/assistant_types';

/** Builds a connected, idle snapshot with defaults. */
export function snapshotFixture(overrides: Partial<AssistantSnapshot> = {}): AssistantSnapshot {
  return {
    conversation: null,
    messages: [],
    nextCursor: null,
    loading: false,
    loadingOlder: false,
    submitting: false,
    connection: 'connected',
    pending: null,
    error: null,
    ...overrides,
  };
}

/** Builds one projected conversation message. */
export function messageFixture(
  overrides: Partial<AssistantConversationMessageDoc> = {},
): AssistantConversationMessageDoc {
  return {
    _id: 'msg-1',
    version: 'assistant_conversation_message_alpha1',
    conversationId: 'conv-1',
    role: 'assistant',
    content: 'Hello',
    channel: 'web',
    createdAt: '2026-12-28T10:00:00.000Z',
    sequence: 1,
    ...overrides,
  };
}

/** Builds one unresolved pending request fixture. */
export function pendingFixture(
  overrides: Partial<AssistantPendingRequest> = {},
): AssistantPendingRequest {
  return {
    username: 'tester',
    submissionId: 'submission-1',
    text: 'Draft the weekly recap',
    createdAt: '2026-12-28T10:00:00.000Z',
    conversationId: 'conv-1',
    projectionIds: {
      user: `assistant_message_durable_${'a'.repeat(64)}_user`,
      assistant: `assistant_message_durable_${'a'.repeat(64)}_assistant`,
    },
    ...overrides,
  };
}

/** Builds one durable request status receipt. */
export function receiptFixture(
  overrides: Partial<AssistantRequestStatus> = {},
): AssistantRequestStatus {
  return {
    requestId: 'web:tester:submission-1',
    conversationId: 'conv-1',
    status: 'working',
    ...overrides,
  } as AssistantRequestStatus;
}

/** A fake session: controllable snapshot plus recorded actions. */
export interface FakeSession {
  readonly session: AssistantSession;
  readonly snapshot: { current: AssistantSnapshot };
  notify(): void;
}

/**
 * Builds a fake assistant session for view/mount tests.
 *
 * @param initial the initial snapshot
 * @return the fake session plus snapshot handle
 */
export function fakeSession(initial: AssistantSnapshot): FakeSession {
  const handle: FakeSession = {
    snapshot: { current: initial },
    notify: (): void => {
      for (const listener of listeners) listener();
    },
  } as FakeSession;
  const listeners = new Set<() => void>();
  const actions = {
    start: vi.fn(),
    stop: vi.fn(),
    send: vi.fn(async (): Promise<void> => undefined),
    retry: vi.fn(async (): Promise<void> => undefined),
    cancel: vi.fn(async (): Promise<void> => undefined),
    refresh: vi.fn(async (): Promise<void> => undefined),
    loadOlder: vi.fn(async (): Promise<void> => undefined),
    dismiss: vi.fn(),
  };
  const session: AssistantSession = {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return (): void => {
        listeners.delete(listener);
      };
    },
    getSnapshot: (): AssistantSnapshot => handle.snapshot.current,
    ...actions,
  };
  Object.assign(handle, { session });
  return handle;
}

/** A session factory recording its inputs and delegating to a fake session. */
export function fakeSessionFactory(fake: FakeSession): {
  createSession: (options: unknown) => AssistantSession;
  calls: unknown[];
} {
  const calls: unknown[] = [];
  return {
    calls,
    createSession: (options: unknown): AssistantSession => {
      calls.push(options);
      return fake.session;
    },
  };
}

/** An unexpired JWT-shaped token fixture (passes isTokenExpired). */
export function validJwt(username: string): string {
  const payload = btoa(
    JSON.stringify({ sub: username, exp: Math.floor(Date.now() / 1000) + 3600 }),
  );
  return `header.${payload}.signature`;
}
