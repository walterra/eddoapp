/**
 * Tests for the assistant prompt transport.
 */
import { settle, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAssistantPrompt, type AssistantPromptEvent } from './assistant_stream';

/** Minimal localStorage mock; http.ts reads the auth token from it. */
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

/** One SSE frame in the server's wire format. */
function sseFrame(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A message_update event carrying a streamed text delta. */
function textDelta(delta: string): unknown {
  return { type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta } };
}

/** Chunk queue over a fetch body stream, fed manually. */
interface ChunkQueue {
  enqueue(chunk: string): void;
  close(): void;
}

/** Builds a body stream plus a queue to feed it chunk by chunk. */
function controllableBody(): { body: ReadableStream<Uint8Array>; queue: ChunkQueue } {
  let controller: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start: (c) => {
      controller = c;
    },
  });
  return {
    body,
    queue: {
      enqueue: (chunk) => {
        controller.enqueue(new TextEncoder().encode(chunk));
      },
      close: () => {
        controller.close();
      },
    },
  };
}

/** Fetch mock serving an SSE body for prompts. */
function sseFetch(body: ReadableStream<Uint8Array>) {
  return vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit): Promise<Response> =>
      new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
  );
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  localStorageMock.store = {};
  vi.unstubAllGlobals();
});

describe('createAssistantPrompt', () => {
  it('accumulates streamed text deltas across chunks', async () => {
    const { body, queue } = controllableBody();
    const events: AssistantPromptEvent[] = [];
    const prompt = createAssistantPrompt({
      fetchImpl: sseFetch(body),
      onEvent: (event) => {
        events.push(event);
      },
    });
    const sending = prompt.send('s1', 'hello');
    queue.enqueue(
      sseFrame('message_update', textDelta('Hel')) + sseFrame('message_update', textDelta('lo')),
    );
    queue.enqueue(
      sseFrame('message_end', {
        type: 'message_end',
        message: { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] },
      }),
    );
    queue.close();
    await sending;
    await settle();

    expect(prompt.stream.text()).toBe('Hello');
    expect(prompt.stream.status()).toBe('done');
    expect(events.map((event) => event.type)).toEqual([
      'message_update',
      'message_update',
      'message_end',
    ]);
    expect(events[2]?.message).toEqual({
      role: 'assistant',
      content: [{ type: 'text', text: 'Hello' }],
    });
  });

  it('reassembles events split across network chunks', async () => {
    const { body, queue } = controllableBody();
    const prompt = createAssistantPrompt({ fetchImpl: sseFetch(body) });
    const sending = prompt.send('s1', 'hi');
    const frame = sseFrame('message_update', textDelta('split'));
    queue.enqueue(frame.slice(0, 20));
    queue.enqueue(frame.slice(20));
    queue.close();
    await sending;
    await settle();

    expect(prompt.stream.text()).toBe('split');
  });

  it('falls back to the SSE event name when the payload lacks type', async () => {
    const { body, queue } = controllableBody();
    const events: AssistantPromptEvent[] = [];
    const prompt = createAssistantPrompt({
      fetchImpl: sseFetch(body),
      onEvent: (event) => {
        events.push(event);
      },
    });
    const sending = prompt.send('s1', 'hi');
    queue.enqueue(`event: checkpoint\ndata: {"cursor":"abc"}\n\n`);
    queue.close();
    await sending;
    await settle();

    expect(events).toEqual([{ type: 'checkpoint', cursor: 'abc' }]);
  });

  it('aborts mid-stream, keeping the text received so far', async () => {
    const { body, queue } = controllableBody();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/abort'))
        return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
      // Real fetch bodies error when their signal aborts; mirror that so the
      // read loop terminates.
      init?.signal?.addEventListener('abort', () => queue.close());
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    });
    const prompt = createAssistantPrompt({ fetchImpl: fetchMock });
    const sending = prompt.send('s1', 'hi');
    queue.enqueue(sseFrame('message_update', textDelta('Partial answer')));
    await waitFor(() => prompt.stream.text() === 'Partial answer');

    await prompt.cancel('s1');
    await sending;
    await settle();

    expect(prompt.stream.text()).toBe('Partial answer');
    expect(prompt.stream.status()).toBe('done');
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/abort'))).toBe(true);
  });

  it('fails the stream on non-2xx responses', async () => {
    const prompt = createAssistantPrompt({
      fetchImpl: vi.fn(async () => new Response('nope', { status: 500 })),
    });
    await prompt.send('s1', 'hi');

    expect(prompt.stream.status()).toBe('errored');
    expect(prompt.stream.text()).toBe('');
  });

  it('posts the prompt with auth header and JSON body', async () => {
    localStorageMock.store.authToken = JSON.stringify({ token: 'jwt-1' });
    const { body, queue } = controllableBody();
    const fetchMock = sseFetch(body);
    const prompt = createAssistantPrompt({ fetchImpl: fetchMock });
    const sending = prompt.send('s1', 'hello');
    queue.close();
    await sending;

    const [input, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(input)).toBe('/api/chat/sessions/s1/prompt');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ message: 'hello' });
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer jwt-1');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
  });

  it('cancel discards the live tail while text keeps the partial', async () => {
    const { body, queue } = controllableBody();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/abort'))
        return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
      init?.signal?.addEventListener('abort', () => queue.close());
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    });
    const prompt = createAssistantPrompt({ fetchImpl: fetchMock });
    const sending = prompt.send('s1', 'hi');
    queue.enqueue(sseFrame('message_update', textDelta('Partial answer')));
    await waitFor(() => prompt.stream.tail() === 'Partial answer');

    await prompt.cancel('s1');
    await sending;
    await settle();

    expect(prompt.stream.tail()).toBe('');
    expect(prompt.stream.text()).toBe('Partial answer');
    expect(prompt.stream.status()).toBe('done');
  });

  it('marks message boundaries into segments', async () => {
    const { body, queue } = controllableBody();
    const prompt = createAssistantPrompt({ fetchImpl: sseFetch(body) });
    const sending = prompt.send('s1', 'hi');
    queue.enqueue(sseFrame('message_update', textDelta('Hello ')));
    await waitFor(() => prompt.stream.tail() === 'Hello ');
    prompt.stream.mark();
    queue.enqueue(sseFrame('message_update', textDelta('World')));
    await waitFor(() => prompt.stream.tail() === 'World');
    prompt.stream.mark();
    queue.close();
    await sending;
    await settle();

    expect(prompt.stream.segments()).toEqual(['Hello ', 'World']);
    expect(prompt.stream.tail()).toBe('');
    expect(prompt.stream.text()).toBe('Hello World');
  });

  it('dispatches events after the chunk text lands, so mark() sees full text', async () => {
    const { body, queue } = controllableBody();
    const prompt = createAssistantPrompt({
      fetchImpl: sseFetch(body),
      onEvent: (event) => {
        // A message_end consumer marks the boundary; the chunk carrying the
        // delta AND the end frame must already be past the boundary.
        if (event.type === 'message_end') prompt.stream.mark();
      },
    });
    const sending = prompt.send('s1', 'hi');
    queue.enqueue(
      sseFrame('message_update', textDelta('Hello')) +
        sseFrame('message_end', {
          type: 'message_end',
          message: { role: 'assistant', content: [{ type: 'text', text: 'Hello' }] },
        }),
    );
    queue.close();
    await sending;
    await settle();

    expect(prompt.stream.segments()).toEqual(['Hello']);
    expect(prompt.stream.tail()).toBe('');
  });
});
