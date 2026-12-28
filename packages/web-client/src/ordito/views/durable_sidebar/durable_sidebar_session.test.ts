/**
 * Tests for the durable session composition: snapshot bridging and the
 * fail-closed storage path (unavailable browser storage reports 'storage'
 * and blocks nothing else).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDurableAssistantSession, createSnapshotSource } from './durable_sidebar_session';
import { fakeSession, snapshotFixture } from './durable_sidebar_test_helpers';

const fetchMock = vi.hoisted(() =>
  vi.fn(async (_url: string, _init?: RequestInit): Promise<Response> => {
    throw new Error('offline');
  }),
);

/** A localStorage mock whose reads fail (quota/private mode simulation). */
function throwingStorage(): Storage {
  return {
    getItem: (): never => {
      throw new Error('storage blocked');
    },
    setItem: (): never => {
      throw new Error('storage blocked');
    },
    removeItem: (): never => {
      throw new Error('storage blocked');
    },
    key: (): never => {
      throw new Error('storage blocked');
    },
    clear: (): never => {
      throw new Error('storage blocked');
    },
    get length(): never {
      throw new Error('storage blocked');
    },
  } as unknown as Storage;
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('createSnapshotSource', () => {
  it('bridges session notifications into the signal', () => {
    const fake = fakeSession(snapshotFixture({ submitting: true }));
    const source = createSnapshotSource(fake.session);
    expect(source.value.peek().submitting).toBe(true);
    fake.snapshot.current = snapshotFixture({ submitting: false, connection: 'reconnecting' });
    fake.notify();
    expect(source.value.peek().submitting).toBe(false);
    expect(source.value.peek().connection).toBe('reconnecting');
    source.dispose();
    fake.snapshot.current = snapshotFixture({ connection: 'blocked' });
    fake.notify();
    expect(source.value.peek().connection).toBe('reconnecting');
  });
});

describe('createDurableAssistantSession', () => {
  it('reports a storage error when the pending store is unavailable', () => {
    const session = createDurableAssistantSession({
      username: 'tester',
      token: 'jwt',
      storage: throwingStorage(),
    });
    session.start();
    expect(session.getSnapshot().error).toBe('storage');
    session.stop();
  });

  it('starts connected and loads history through the browser client', async () => {
    fetchMock.mockImplementationOnce(
      async (): Promise<Response> =>
        new Response(
          JSON.stringify({
            conversation: null,
            messages: [],
            nextCursor: null,
            changeCursor: 'cursor-1',
          }),
          { headers: { 'Content-Type': 'application/json' }, status: 200 },
        ),
    );
    const session = createDurableAssistantSession({ username: 'tester', token: 'jwt' });
    session.start();
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls[0]?.[0]).toContain('/api/assistant/conversation');
    });
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt');
    session.stop();
  });
});
