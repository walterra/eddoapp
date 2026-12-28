/**
 * Tests for the ordito assistant panel view.
 */
import type { TemplateResult } from '@orditojs/core';
import { render, settle, userEvent, waitFor, type RenderResult } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAssistantPanel, type AssistantPanelView } from './assistant_panel_view';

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

/** An assistant message_end event with text content. */
function assistantMessageEnd(text: string, extraBlocks: unknown[] = []): string {
  return sseFrame('message_end', {
    type: 'message_end',
    message: { role: 'assistant', content: [{ type: 'text', text }, ...extraBlocks] },
  });
}

/** Chunk queue over a fetch body stream, fed manually. */
interface ChunkQueue {
  enqueue(chunk: string): void;
  close(): void;
}

/** Builds a body stream plus a queue to feed it chunk by chunk. */
function controllableBody(): { body: ReadableStream<Uint8Array>; queue: ChunkQueue } {
  let controller: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const body = new ReadableStream<Uint8Array>({
    start: (c) => {
      controller = c;
    },
  });
  return {
    body,
    queue: {
      enqueue: (chunk) => {
        if (!closed) controller.enqueue(new TextEncoder().encode(chunk));
      },
      close: () => {
        if (closed) return;
        closed = true;
        controller.close();
      },
    },
  };
}

/** Tracks panels so afterEach can dispose them. */
const panels: AssistantPanelView[] = [];

/** Fetch mock: prompts get the SSE body, aborts get a JSON receipt. */
function panelFetch(body: ReadableStream<Uint8Array>, queue: ChunkQueue) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (url.endsWith('/abort'))
      return new Response('{}', { headers: { 'Content-Type': 'application/json' } });
    // Real fetch bodies error when their signal aborts; mirror that so the
    // read loop terminates.
    init?.signal?.addEventListener('abort', () => queue.close());
    return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
  });
}

/** Sends composer text through the UI. */
function sendFrom(view: RenderResult, text: string): void {
  const textarea = view.container.querySelector('textarea');
  const sendButton = view.container.querySelector('.oc-composer__send');
  expect(textarea).not.toBeNull();
  expect(sendButton).not.toBeNull();
  userEvent.type(textarea!, text);
  userEvent.click(sendButton!);
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  for (const panel of panels.splice(0)) panel.dispose();
  localStorageMock.store = {};
  vi.unstubAllGlobals();
});

describe('assistant panel view', () => {
  it('renders composer, streams a markdown answer, and commits it', async () => {
    const { body, queue } = controllableBody();
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl: panelFetch(body, queue) });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);
    expect(view.container.querySelector('textarea')).not.toBeNull();

    sendFrom(view, 'What is 2+2?');
    await waitFor(
      () => view.container.querySelector('.oc-chat__msg--user')?.textContent === 'What is 2+2?',
    );

    queue.enqueue(
      sseFrame('message_update', textDelta('**2** + 2 = ')) +
        sseFrame('message_update', textDelta('4')),
    );
    await waitFor(
      () => view.container.querySelector('.oc-assistant__live')?.textContent === '2 + 2 = 4',
    );

    queue.enqueue(assistantMessageEnd('**2** + 2 = 4'));
    queue.enqueue(sseFrame('agent_end', { type: 'agent_end' }));
    queue.close();
    await settle();

    await waitFor(
      () => view.container.querySelector('.oc-chat__msg--assistant strong')?.textContent === '2',
    );
    await waitFor(() =>
      view.container.querySelector('.oc-assistant__live')?.hasAttribute('hidden'),
    );
  });

  it('cancels the request and hides the indicator', async () => {
    const { body, queue } = controllableBody();
    const fetchMock = panelFetch(body, queue);
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl: fetchMock });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    sendFrom(view, 'keep working');
    queue.enqueue(sseFrame('message_update', textDelta('Working on it')));
    await waitFor(
      () => view.container.querySelector('.oc-assistant__live')?.textContent === 'Working on it',
    );
    await waitFor(() =>
      expect(view.container.querySelector('.oc-stream')?.hasAttribute('hidden')).toBe(false),
    );

    userEvent.click(view.container.querySelector('.oc-stream__cancel')!);
    await settle();

    await waitFor(() =>
      expect(view.container.querySelector('.oc-stream')?.hasAttribute('hidden')).toBe(true),
    );
    await waitFor(() =>
      expect(view.container.querySelector('.oc-assistant__live')?.hasAttribute('hidden')).toBe(
        true,
      ),
    );
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/abort'))).toBe(true);
  });

  it('renders tool cards from message_end payloads', async () => {
    const { body, queue } = controllableBody();
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl: panelFetch(body, queue) });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    sendFrom(view, 'list files');
    queue.enqueue(
      assistantMessageEnd('Let me check.', [
        { type: 'toolCall', id: 'call-1', name: 'bash', arguments: { command: 'ls' } },
      ]),
    );
    await waitFor(() => view.container.querySelector('.oc-tool__name')?.textContent === 'bash');
    await waitFor(() =>
      expect(view.container.querySelector('.oc-tool__badge')?.textContent).toBe('Running'),
    );

    queue.enqueue(
      sseFrame('message_end', {
        type: 'message_end',
        message: {
          role: 'toolResult',
          toolCallId: 'call-1',
          content: [{ type: 'text', text: 'file.txt' }],
          isError: false,
        },
      }),
    );
    queue.enqueue(sseFrame('agent_end', { type: 'agent_end' }));
    queue.close();
    await settle();

    await waitFor(() =>
      expect(view.container.querySelector('.oc-tool__badge')?.textContent).toBe('Done'),
    );
    const payloads = view.container.querySelectorAll('.oc-tool__payload');
    expect(payloads[payloads.length - 1]?.textContent).toContain('file.txt');
  });

  it('surfaces server error events in the error alert', async () => {
    const { body, queue } = controllableBody();
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl: panelFetch(body, queue) });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    sendFrom(view, 'boom please');
    queue.enqueue(sseFrame('error', { type: 'error', error: 'boom' }));
    queue.close();
    await settle();

    await waitFor(() =>
      expect(view.container.querySelector('.oc-assistant__error')?.textContent?.trim()).toBe(
        'boom',
      ),
    );
  });
});
