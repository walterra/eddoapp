/**
 * Unit tests for the SSE changes stream with a mocked nano changes reader.
 * Covers event emission, heartbeat comments, and disconnect cancellation.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const listeners: Record<string, Array<(arg?: unknown) => void>> = {};
  return {
    emitter: {
      on: (event: string, listener: (arg?: unknown) => void) => {
        (listeners[event] ??= []).push(listener);
      },
      emit: (event: string, arg?: unknown) => {
        listeners[event]?.forEach((listener) => listener(arg));
      },
      removeAllListeners: () => {
        for (const key of Object.keys(listeners)) delete listeners[key];
      },
    },
    stop: vi.fn(),
    start: vi.fn(),
  };
});
mocks.start.mockReturnValue(mocks.emitter);

vi.mock('nano', () => ({
  default: () => ({
    db: { use: () => ({ changesReader: { start: mocks.start, stop: mocks.stop } }) },
  }),
}));

vi.mock('../config', () => ({
  config: { couchdb: { url: 'http://couch.test:5984' } },
}));

vi.mock('../utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  withSpan: (
    _name: string,
    _attributes: unknown,
    fn: (span: { setAttribute: (k: string, v: string) => void }) => unknown,
  ) => fn({ setAttribute: () => undefined }),
}));

vi.mock('../middleware/user-db', () => {
  const context = {
    userId: 'user-1',
    username: 'alice',
    userDatabaseName: 'eddo_alice',
    userDatabaseUrl: 'http://couch.test:5984/eddo_alice',
    attachmentsDatabaseName: 'eddo_attachments_alice',
    attachmentsDatabaseUrl: 'http://couch.test:5984/eddo_attachments_alice',
  };
  return {
    userDatabaseMiddleware: async (_c: unknown, next: () => Promise<void>) => {
      await next();
    },
    getUserDatabaseContext: () => context,
  };
});

import { CHANGES_HEARTBEAT_INTERVAL_MS, createChangesStreamRoutes } from './changes-stream';

/** Reads the next chunk from an SSE response body */
async function readChunk(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  const { value } = await reader.read();
  return new TextDecoder().decode(value);
}

function openStream(heartbeatIntervalMs = 50) {
  const app = createChangesStreamRoutes({ heartbeatIntervalMs });
  return app.request('/');
}

afterEach(() => {
  vi.clearAllMocks();
  mocks.emitter.removeAllListeners();
});

describe('GET /api/changes', () => {
  it('exports a 15 second heartbeat interval', () => {
    expect(CHANGES_HEARTBEAT_INTERVAL_MS).toBe(15_000);
  });

  it('opens an event stream starting at now', async () => {
    const response = await openStream();
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/event-stream');
    expect(mocks.start).toHaveBeenCalledWith({ since: 'now', includeDocs: false });
    await response.body?.cancel();
  });

  it('emits one SSE event per change', async () => {
    const response = await openStream();
    const reader = response.body!.getReader();
    mocks.emitter.emit('change', { id: 'todo-1', changes: [{ rev: '2-b' }], seq: 5 });
    const chunk = await readChunk(reader);
    expect(chunk).toBe('data: {"id":"todo-1","changes":[{"rev":"2-b"}]}\n\n');
    await reader.cancel();
  });

  it('filters invalid change payloads', async () => {
    const response = await openStream(1000);
    const reader = response.body!.getReader();
    mocks.emitter.emit('change', { id: 42 });
    mocks.emitter.emit('change', { id: 'todo-2', changes: [{ rev: '1-a' }] });
    const chunk = await readChunk(reader);
    expect(chunk).toContain('"id":"todo-2"');
    await reader.cancel();
  });

  it('writes heartbeat comments on the interval', async () => {
    const response = await openStream(20);
    const reader = response.body!.getReader();
    const chunk = await readChunk(reader);
    expect(chunk).toBe(': ping\n\n');
    await reader.cancel();
  });

  it('cancels the feed when the client disconnects', async () => {
    const response = await openStream(10);
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(mocks.stop).toHaveBeenCalledTimes(1);
  });
});
