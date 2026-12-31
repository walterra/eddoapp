/**
 * Tests for the ordito changes bridge.
 */
import { peekResource, resource } from '@orditojs/core';
import { waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startChangesBridge, TODOS_KEY_PREFIX } from './changes_bridge';
import { isKeyFetching, resetFetchTracker } from './fetch_tracker';
import { orditoKey } from './todo_resources';
import { trackedResource } from './tracked_resource';

const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: vi.fn((key: string) => localStorageMock.store[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageMock.store[key] = value;
  }),
  removeItem: vi.fn((key: string) => {
    delete localStorageMock.store[key];
  }),
  clear: vi.fn(() => {
    localStorageMock.store = {};
  }),
  key: vi.fn(() => null),
  length: 0,
};

/** Builds a streaming fetch that emits the given SSE chunks then hangs. */
function streamingFetch(chunks: string[]): typeof fetch {
  return vi.fn(async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        // Keep the stream open like a real SSE endpoint.
      },
    });
    return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  resetFetchTracker();
  vi.unstubAllGlobals();
});

/** Opens the SSE stub once per URL, no matter how many times it is called. */
function streamingFetchOnce(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return streamingFetch(['data: {"id":"doc1"}\n\n'])(input, init);
}

describe('startChangesBridge', () => {
  it('revalidates todos-prefixed resources on change events', async () => {
    const key = orditoKey('todos', 'byDueDate', '2026-12-21', '2026-12-28');
    // Server truth changes behind the scenes; invalidation must refetch it.
    let serverTodos = ['a'];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ todos: serverTodos }), { status: 200 })),
    );
    const seeded = resource<string[]>(async () => serverTodos, { key });
    await seeded.refresh();
    expect(peekResource(key)).toEqual(['a']);

    serverTodos = ['a', 'b'];
    vi.stubGlobal('fetch', streamingFetch(['data: {"id":"doc1"}\n\n']));

    const bridge = startChangesBridge();
    await waitFor(() => JSON.stringify(peekResource(key)) === JSON.stringify(['a', 'b']));
    bridge.close()();
  });

  it('reports the event count through onChange', async () => {
    vi.stubGlobal(
      'fetch',
      streamingFetch([
        'data: {"id":"doc1"}\n\n',
        'data: {"id":"doc2"}\n\n',
        'data: {"id":"doc3"}\n\n',
      ]),
    );

    const counts: number[] = [];
    const bridge = startChangesBridge({
      prefixes: [TODOS_KEY_PREFIX],
      onChange: (count) => counts.push(count),
    });
    await waitFor(() => counts.length >= 3);
    expect(counts).toEqual([1, 2, 3]);
    bridge.close()();
  });

  it('invalidates a custom prefix', async () => {
    const key = orditoKey('contexts', 'all');
    let serverContexts = ['work'];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(serverContexts), { status: 200 })),
    );
    const seeded = resource<string[]>(async () => serverContexts, { key });
    await seeded.refresh();

    serverContexts = ['work', 'home'];
    vi.stubGlobal('fetch', streamingFetch(['data: {"id":"design-doc"}\n\n']));
    const bridge = startChangesBridge({ prefixes: [['contexts']] });
    await waitFor(() => JSON.stringify(peekResource(key)) === JSON.stringify(['work', 'home']));
    bridge.close()();
  });

  it('shares one stream across concurrent consumers', async () => {
    const fetchMock = vi.fn(async () => {
      const stream = new ReadableStream<Uint8Array>({ start: (controller) => controller.close() });
      return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = startChangesBridge();
    const second = startChangesBridge();
    await waitFor(() => fetchMock.mock.calls.length === 1);
    expect(fetchMock.mock.calls.length).toBe(1);

    // Unregistering one consumer keeps the single stream alive.
    first.close()();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock.mock.calls.length).toBe(1);

    // The last consumer leaves: the close defers a microtask, and a
    // synchronous re-subscribe (island re-key, StrictMode remount) reuses
    // the live stream instead of opening a second connection.
    second.close()();
    const third = startChangesBridge();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(fetchMock.mock.calls.length).toBe(1);

    // With no consumers left, the deferred close tears the shared stream
    // down; a later subscriber opens a fresh one.
    third.close()();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const fourth = startChangesBridge();
    await waitFor(() => fetchMock.mock.calls.length === 2);
    fourth.close()();
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  it('never invalidates a key whose fetch is inflight', async () => {
    const key = orditoKey('todos', 'storm', 'range');
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).includes('/api/changes')) return streamingFetchOnce(input, init);
        return Promise.resolve(new Response(null, { status: 204 }));
      }),
    );

    // A tracked resource whose fetch hangs until its signal aborts; the
    // counters observe cancels and re-issues of the fetcher itself.
    let fetcherCalls = 0;
    let fetcherAborted = false;
    const hanging = trackedResource<string[]>(
      async (signal: AbortSignal) => {
        fetcherCalls += 1;
        await new Promise<string[]>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            fetcherAborted = true;
            reject(new Error('aborted'));
          });
        });
        return [];
      },
      { key },
    );
    // A tracked read (not refresh) starts the fetch as a background fetch;
    // invalidation would abort exactly this kind of inflight request.
    void hanging();
    await waitFor(() => isKeyFetching(key));
    expect(fetcherCalls).toBe(1);

    let dispatched = 0;
    const bridge = startChangesBridge({ onChange: () => (dispatched += 1) });
    await waitFor(() => dispatched >= 1);

    // The change event ran an invalidation round: the inflight fetch must
    // survive untouched, with no aborted fetch and no re-issue.
    expect(fetcherAborted).toBe(false);
    expect(fetcherCalls).toBe(1);
    expect(isKeyFetching(key)).toBe(true);

    bridge.close()();
  });
});
