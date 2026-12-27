/**
 * Tests for the ordito changes bridge.
 */
import { peekResource, resource } from '@orditojs/core';
import { waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startChangesBridge, TODOS_KEY_PREFIX } from './changes_bridge';
import { orditoKey } from './todo_resources';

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
  vi.unstubAllGlobals();
});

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
});
