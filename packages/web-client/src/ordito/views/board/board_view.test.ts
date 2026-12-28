/**
 * Tests for the ordito board view: rendering, filters, and the optimistic
 * completion toggle (apply and rollback). Modeled on todo_resources.test.ts:
 * mocked localStorage + global fetch, keyed cache assertions via peekResource.
 */
import { clearResourceCache, peekResource } from '@orditojs/core';
import { settle, userEvent, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Todo } from '@eddo/core-shared';

import { todosRangeKey } from '../../todo_resources';
import { type DateRange } from './board_columns';
import { mount } from './board_view';

const RANGE: DateRange = { start: '2026-12-21', end: '2026-12-27' };
const RANGE_KEY = todosRangeKey(RANGE.start, RANGE.end);

function makeTodo(id: string, overrides: Partial<Todo> = {}): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: '2026-12-22',
    link: null,
    repeat: null,
    tags: [],
    title: `todo ${id}`,
    version: 'alpha4',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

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

/** Routes the mocked server: range todos, contexts, active ids, PUT. */
function mockApi(options: {
  todos: Todo[];
  contexts?: string[];
  activeIds?: string[];
  put?: (body: Todo) => Response | Promise<Response>;
}): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === 'PUT') {
      const body = JSON.parse(String(init.body)) as Todo;
      return options.put ? options.put(body) : jsonResponse(body);
    }
    if (url.includes('/api/todos?')) return jsonResponse({ todos: options.todos });
    if (url.endsWith('/contexts')) return jsonResponse({ contexts: options.contexts ?? [] });
    if (url.endsWith('/active')) return jsonResponse({ ids: options.activeIds ?? [] });
    return new Response(null, { status: 204 });
  });
  return fetchMock;
}

let container: HTMLElement;
let dispose: (() => void) | undefined;

function mountBoard(options: {
  todos: Todo[];
  contexts?: string[];
  activeIds?: string[];
  put?: (body: Todo) => Response | Promise<Response>;
}): ReturnType<typeof vi.fn> {
  const fetchMock = mockApi(options);
  vi.stubGlobal('fetch', fetchMock);
  dispose = mount(container, { range: RANGE, live: false });
  return fetchMock;
}

const cardFor = (todoId: string): HTMLElement | null =>
  container.querySelector(`[data-todo-id="${todoId}"]`);

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  container.remove();
  clearResourceCache();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('board rendering', () => {
  it('renders one column per context, sorted by context name', async () => {
    mountBoard({
      todos: [
        makeTodo('w1', { context: 'work', title: 'Write docs', due: '2026-12-22' }),
        makeTodo('p1', { context: 'private', title: 'Plan trip', due: '2026-12-23' }),
      ],
    });
    await settle();
    await waitFor(() => container.querySelectorAll('.ob-board__column').length === 2);

    const contexts = Array.from(container.querySelectorAll('.ob-board__column')).map((column) =>
      column.getAttribute('data-context'),
    );
    expect(contexts).toEqual(['private', 'work']);
    expect(cardFor('w1')?.textContent).toContain('Write docs');
  });

  it('shows a running-timer indicator only on active todos', async () => {
    mountBoard({
      todos: [makeTodo('t1'), makeTodo('t2')],
      activeIds: ['t1'],
    });
    await settle();
    await waitFor(() => cardFor('t1') !== null);

    expect(cardFor('t1')?.querySelector('.ob-card__timer')?.hasAttribute('hidden')).toBe(false);
    expect(cardFor('t2')?.querySelector('.ob-card__timer')?.hasAttribute('hidden')).toBe(true);
  });

  it('filters columns when a context chip is pressed', async () => {
    mountBoard({
      todos: [makeTodo('w1', { context: 'work' }), makeTodo('h1', { context: 'home' })],
      contexts: ['work', 'home'],
    });
    await settle();
    await waitFor(() => container.querySelectorAll('.ob-board__column').length === 2);

    const chip = container.querySelector('[data-context="work"].ob-context-filter');
    expect(chip).not.toBeNull();
    userEvent.click(chip!);
    await settle();

    expect(chip!.getAttribute('aria-pressed')).toBe('true');
    const contexts = Array.from(container.querySelectorAll('.ob-board__column')).map((column) =>
      column.getAttribute('data-context'),
    );
    expect(contexts).toEqual(['work']);
  });

  it('filters by completion status through the header buttons', async () => {
    mountBoard({
      todos: [makeTodo('o1'), makeTodo('d1', { completed: '2026-12-22T10:00:00.000Z' })],
    });
    await settle();
    await waitFor(() => cardFor('o1') !== null);

    userEvent.click(container.querySelector('[data-status="completed"]')!);
    await settle();

    expect(cardFor('o1')).toBeNull();
    expect(cardFor('d1')?.getAttribute('data-completed')).toBe('true');
  });
});

describe('optimistic completion toggle', () => {
  it('updates cache and UI before the server answers', async () => {
    const todo = makeTodo('a', { context: 'work' });
    let signalPutStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      signalPutStarted = resolve;
    });
    const fetchMock = mountBoard({
      todos: [todo],
      put: () => {
        signalPutStarted!();
        return new Promise<Response>(() => {});
      },
    });
    await settle();
    await waitFor(() => cardFor('a') !== null);

    userEvent.click(cardFor('a')!.querySelector('[role="checkbox"]')!);
    await started;
    await settle();

    // Cache flipped by the optimistic write while the PUT is still in flight.
    expect(peekResource<Todo[]>(RANGE_KEY)?.[0]?.completed).not.toBeNull();
    // Card re-rendered under its new completion key.
    expect(cardFor('a')?.getAttribute('data-completed')).toBe('true');
    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(putCall).toBeDefined();
    expect(String(putCall![0])).toContain('/api/todos/a');
  });

  it('rolls back cache and UI when the server rejects the toggle', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mountBoard({
      todos: [makeTodo('a')],
      put: () => jsonResponse({ error: 'conflict' }, 409),
    });
    await settle();
    await waitFor(() => cardFor('a') !== null);

    userEvent.click(cardFor('a')!.querySelector('[role="checkbox"]')!);
    await waitFor(() => peekResource<Todo[]>(RANGE_KEY)?.[0]?.completed === null);
    await settle();

    expect(cardFor('a')?.getAttribute('data-completed')).toBe('false');
    expect(cardFor('a')?.querySelector('[role="checkbox"]')?.getAttribute('aria-checked')).toBe(
      'false',
    );
    expect(errorSpy).toHaveBeenCalled();
  });
});
