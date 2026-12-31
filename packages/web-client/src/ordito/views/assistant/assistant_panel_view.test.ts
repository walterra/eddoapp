/**
 * Tests for the ordito assistant panel view.
 */
import type { TemplateResult } from '@orditojs/core';
import { clearResourceCache, signal } from '@orditojs/core';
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
  // Default thread router (404s every GET): keeps hydration deterministic
  // for tests that do not stub their own fetch.
  vi.stubGlobal('fetch', threadRouter({}).fetch);
});

afterEach(() => {
  for (const panel of panels.splice(0)) panel.dispose();
  localStorageMock.store = {};
  clearResourceCache();
  vi.unstubAllGlobals();
});

/** A running session stub for the thread GET. */
function sessionStub(id: string, patch: Record<string, unknown> = {}): Record<string, unknown> {
  return { _id: id, containerState: 'running', worktreeState: 'ready', ...patch };
}

/** A persisted user message entry. */
function persistedUser(id: string, text: string): unknown {
  return {
    type: 'message',
    id,
    parentId: null,
    timestamp: '2026-01-01T00:00:00.000Z',
    message: { role: 'user', content: text },
  };
}

/** A persisted assistant message entry with block content. */
function persistedAssistant(id: string, content: unknown[]): unknown {
  return {
    type: 'message',
    id,
    parentId: null,
    timestamp: '2026-01-01T00:00:00.000Z',
    message: { role: 'assistant', content },
  };
}

/** JSON response helper for the thread GET stubs. */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Fetch router: per-session thread GETs plus a recorded call list. */
function threadRouter(bodies: Record<string, unknown>): {
  fetch: typeof fetch;
  calls: string[];
} {
  const calls: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    calls.push(url);
    const sessionId = url.split('/api/chat/sessions/')[1]?.split('?')[0] ?? '';
    const body = bodies[sessionId];
    if (body !== undefined) return jsonResponse(body);
    return jsonResponse({ error: 'not found' }, 404);
  });
  return { fetch: fetchMock as unknown as typeof fetch, calls };
}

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

  it('renders thinking blocks and images from message_end payloads', async () => {
    const { body, queue } = controllableBody();
    vi.stubGlobal('fetch', threadRouter({}).fetch);
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl: panelFetch(body, queue) });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    sendFrom(view, 'what do you see?');
    queue.enqueue(
      assistantMessageEnd('I see it.', [
        { type: 'thinking', thinking: 'pondering the picture' },
        { type: 'image', data: 'QUJD', mimeType: 'image/png' },
      ]),
    );
    queue.enqueue(sseFrame('agent_end', { type: 'agent_end' }));
    queue.close();
    await settle();

    await waitFor(
      () =>
        view.container.querySelector('.oc-assistant__thinking p')?.textContent ===
        'pondering the picture',
    );
    const image = view.container.querySelector('.oc-assistant__image');
    expect(image?.getAttribute('src')).toBe('data:image/png;base64,QUJD');
  });

  it('commits consecutive messages by marking segmentation boundaries', async () => {
    const { body, queue } = controllableBody();
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl: panelFetch(body, queue) });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    sendFrom(view, 'two messages');
    queue.enqueue(
      sseFrame('message_update', textDelta('**first**')) +
        sseFrame('message_end', {
          type: 'message_end',
          message: { role: 'assistant', content: [{ type: 'text', text: '**first**' }] },
        }),
    );
    await waitFor(
      () =>
        view.container.querySelector('.oc-chat__msg--assistant strong')?.textContent === 'first',
    );

    queue.enqueue(
      sseFrame('message_update', textDelta('second')) +
        sseFrame('message_end', {
          type: 'message_end',
          message: { role: 'assistant', content: [{ type: 'text', text: 'second' }] },
        }),
    );
    queue.enqueue(sseFrame('agent_end', { type: 'agent_end' }));
    queue.close();
    await settle();

    const messages = view.container.querySelectorAll('.oc-chat__msg--assistant');
    expect(messages).toHaveLength(2);
    expect(messages[1]?.textContent).toContain('second');
    // The live tail hid after the last boundary mark.
    await waitFor(() =>
      expect(view.container.querySelector('.oc-assistant__live')?.hasAttribute('hidden')).toBe(
        true,
      ),
    );
  });
});

describe('assistant panel history hydration', () => {
  it('hydrates persisted entries (user, assistant, tool card) on mount', async () => {
    const router = threadRouter({
      s1: {
        session: sessionStub('s1'),
        entries: [
          persistedUser('e1', 'earlier question'),
          persistedAssistant('e2', [
            { type: 'text', text: 'earlier answer' },
            { type: 'toolCall', id: 'call-9', name: 'read', arguments: { path: 'x' } },
          ]),
          {
            type: 'message',
            id: 'e3',
            parentId: null,
            timestamp: '2026-01-01T00:00:00.000Z',
            message: {
              role: 'toolResult',
              toolCallId: 'call-9',
              content: [{ type: 'text', text: 'file contents' }],
              isError: false,
            },
          },
        ],
      },
    });
    vi.stubGlobal('fetch', router.fetch);
    const { body, queue } = controllableBody();
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl: panelFetch(body, queue) });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    await waitFor(
      () => view.container.querySelector('.oc-chat__msg--user')?.textContent === 'earlier question',
    );
    expect(view.container.textContent).toContain('earlier answer');
    await waitFor(() => view.container.querySelector('.oc-tool__name')?.textContent === 'read');
    await waitFor(() =>
      expect(view.container.querySelector('.oc-tool__badge')?.textContent).toBe('Done'),
    );
    // The session is running: the status panel stays hidden.
    const status = view.container.querySelector('.oc-session-status');
    expect(status?.hasAttribute('hidden')).toBe(true);
  });

  it('hydrates persisted user images through the parts model', async () => {
    const router = threadRouter({
      s1: {
        session: sessionStub('s1'),
        entries: [
          {
            type: 'message',
            id: 'e1',
            parentId: null,
            timestamp: '2026-01-01T00:00:00.000Z',
            message: {
              role: 'user',
              content: [
                { type: 'text', text: 'what is this?' },
                { type: 'image', data: 'UU5H', mimeType: 'image/png' },
              ],
            },
          },
        ],
      },
    });
    vi.stubGlobal('fetch', router.fetch);
    const { body, queue } = controllableBody();
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl: panelFetch(body, queue) });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    await waitFor(() => view.container.textContent?.includes('what is this?') ?? false);
    const image = view.container.querySelector('.oc-chat__msg--user .oc-assistant__image');
    expect(image?.getAttribute('src')).toBe('data:image/png;base64,UU5H');
  });

  it('re-keys and re-hydrates on switchSession', async () => {
    const router = threadRouter({
      s1: { session: sessionStub('s1'), entries: [persistedUser('e1', 'alpha thread')] },
      s2: { session: sessionStub('s2'), entries: [persistedUser('e2', 'beta thread')] },
    });
    vi.stubGlobal('fetch', router.fetch);
    const { body, queue } = controllableBody();
    const fetchImpl = panelFetch(body, queue);
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    await waitFor(() => view.container.textContent?.includes('alpha thread') ?? false);

    panel.switchSession('s2');
    await waitFor(() => view.container.textContent?.includes('beta thread') ?? false);
    expect(view.container.textContent).not.toContain('alpha thread');
    expect(panel.currentSessionId.peek()).toBe('s2');
    // Switching aborts the previous session's in-flight request.
    expect(router.calls.some((url) => url.includes('/api/chat/sessions/s2'))).toBe(true);
  });

  it('reacts to a signal session source', async () => {
    const router = threadRouter({
      s1: { session: sessionStub('s1'), entries: [persistedUser('e1', 'signal alpha')] },
      s2: { session: sessionStub('s2'), entries: [persistedUser('e2', 'signal beta')] },
    });
    vi.stubGlobal('fetch', router.fetch);
    const source = signal('s1');
    const { body, queue } = controllableBody();
    const panel = createAssistantPanel({ sessionId: source, fetchImpl: panelFetch(body, queue) });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    await waitFor(() => view.container.textContent?.includes('signal alpha') ?? false);
    source.set('s2');
    await waitFor(() => view.container.textContent?.includes('signal beta') ?? false);
    expect(view.container.textContent).not.toContain('signal alpha');
  });

  it('shows the session status panel with setup logs when not running', async () => {
    const router = threadRouter({
      s1: {
        session: sessionStub('s1', {
          containerState: 'pending',
          setupLogs: [
            {
              step: 'install',
              status: 'started',
              message: 'Installing dependencies',
              timestamp: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
        entries: [],
      },
    });
    vi.stubGlobal('fetch', router.fetch);
    const { body, queue } = controllableBody();
    const panel = createAssistantPanel({ sessionId: 's1', fetchImpl: panelFetch(body, queue) });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);

    await waitFor(() => view.container.textContent?.includes('Installing dependencies') ?? false);
    expect(view.container.textContent).toContain('Session is pending');
    expect(view.container.querySelector('.oc-session-status__start')).not.toBeNull();
  });

  it('skips hydration when hydrateHistory is false', async () => {
    const router = threadRouter({
      s1: { session: sessionStub('s1'), entries: [persistedUser('e1', 'never shown')] },
    });
    vi.stubGlobal('fetch', router.fetch);
    const { body, queue } = controllableBody();
    const panel = createAssistantPanel({
      sessionId: 's1',
      fetchImpl: panelFetch(body, queue),
      hydrateHistory: false,
    });
    panels.push(panel);
    const view = render((): TemplateResult => panel.result);
    await settle();

    expect(view.container.textContent).not.toContain('never shown');
  });
});
