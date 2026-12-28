/**
 * Tests for the ordito board view: rendering, filters, and the optimistic
 * completion toggle (apply and rollback). Modeled on todo_resources.test.ts:
 * mocked localStorage + global fetch, keyed cache assertions via peekResource.
 */
import { clearResourceCache, peekResource } from '@orditojs/core';
import { settle, userEvent, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Todo } from '@eddo/core-shared';

import { activeIdsKey, todosRangeKey } from '../../todo_resources';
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

/** Routes the mocked server: range todos, activities, children, filters, PUT. */
function mockApi(options: {
  todos: Todo[];
  contexts?: string[];
  tags?: string[];
  activeIds?: string[];
  activities?: Todo[];
  children?: Todo[];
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
    if (url.endsWith('/tags')) return jsonResponse({ tags: options.tags ?? [] });
    if (url.endsWith('/active')) return jsonResponse({ ids: options.activeIds ?? [] });
    if (url.includes('/api/todos/activities')) {
      return jsonResponse({ todos: options.activities ?? [] });
    }
    if (url.includes('/api/todos/children')) {
      return jsonResponse({ todos: options.children ?? [] });
    }
    return new Response(null, { status: 204 });
  });
  return fetchMock;
}

let container: HTMLElement;
let dispose: (() => void) | undefined;

function mountBoard(options: {
  todos: Todo[];
  contexts?: string[];
  tags?: string[];
  activeIds?: string[];
  activities?: Todo[];
  children?: Todo[];
  put?: (body: Todo) => Response | Promise<Response>;
  now?: Date;
  timeZone?: string;
}): ReturnType<typeof vi.fn> {
  const fetchMock = mockApi(options);
  vi.stubGlobal('fetch', fetchMock);
  dispose = mount(container, {
    range: RANGE,
    live: false,
    ...(options.now ? { now: options.now } : {}),
    ...(options.timeZone ? { timeZone: options.timeZone } : {}),
  });
  return fetchMock;
}

const cardFor = (todoId: string): HTMLElement | null =>
  container.querySelector(`[data-todo-id="${todoId}"]`);

const groupForDate = (date: string): HTMLElement | null =>
  container.querySelector(`.ob-board__date-group[data-date="${date}"]`);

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

describe('time tracking on cards', () => {
  it('starts tracking on click, flips the timer state optimistically, and PUTs the entry', async () => {
    let resolvePut: ((response: Response) => void) | undefined;
    const fetchMock = mountBoard({
      todos: [makeTodo('t1')],
      put: () =>
        new Promise<Response>((resolve) => {
          resolvePut = resolve;
        }),
    });
    await settle();
    await waitFor(() => cardFor('t1') !== null);

    userEvent.click(cardFor('t1')!.querySelector('.ob-card__timer-button')!);
    await waitFor(() => peekResource<string[]>(activeIdsKey())?.includes('t1') === true);

    expect(
      cardFor('t1')?.querySelector('.ob-card__timer-button')?.getAttribute('data-active'),
    ).toBe('true');
    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(putCall).toBeDefined();
    const body = JSON.parse(String(putCall![1]?.body)) as Todo;
    expect(Object.values(body.active)).toEqual([null]);

    resolvePut?.(jsonResponse(body));
    await settle();
  });

  it('stamps the running entry when stopping tracking', async () => {
    const fetchMock = mountBoard({
      todos: [makeTodo('t1', { active: { '2026-12-22T09:00:00.000Z': null } })],
      activeIds: ['t1'],
    });
    await settle();
    await waitFor(() => cardFor('t1') !== null);

    userEvent.click(cardFor('t1')!.querySelector('.ob-card__timer-button')!);
    await settle();

    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(putCall).toBeDefined();
    const body = JSON.parse(String(putCall![1]?.body)) as Todo;
    expect(body.active['2026-12-22T09:00:00.000Z']).not.toBeNull();
  });
});

describe('drag and drop', () => {
  const fire = (element: Element, type: string): void => {
    element.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
  };
  const groupFor = (date: string): HTMLElement =>
    container.querySelector(`.ob-board__date-group[data-date="${date}"]`)!;

  it('moves a card to another date with a due-date PUT', async () => {
    const fetchMock = mountBoard({
      todos: [makeTodo('d1', { due: '2026-12-22' }), makeTodo('d2', { due: '2026-12-23' })],
    });
    await settle();
    await waitFor(() => cardFor('d1') !== null);

    fire(cardFor('d1')!, 'dragstart');
    fire(groupFor('2026-12-23'), 'dragover');
    fire(groupFor('2026-12-23'), 'drop');
    await settle();

    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(putCall).toBeDefined();
    expect((JSON.parse(String(putCall![1]?.body)) as Todo).due).toBe('2026-12-23');
  });

  it('moves a card to another context with a column-header drop', async () => {
    const fetchMock = mountBoard({
      todos: [makeTodo('c1', { context: 'work' }), makeTodo('c2', { context: 'home' })],
    });
    await settle();
    await waitFor(() => cardFor('c1') !== null);

    fire(cardFor('c1')!, 'dragstart');
    fire(container.querySelector('.ob-board__column[data-context="home"] header')!, 'drop');
    await settle();

    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(putCall).toBeDefined();
    expect((JSON.parse(String(putCall![1]?.body)) as Todo).context).toBe('home');
  });

  it('skips the server call for no-op drops', async () => {
    const fetchMock = mountBoard({ todos: [makeTodo('n1', { due: '2026-12-22' })] });
    await settle();
    await waitFor(() => cardFor('n1') !== null);

    fire(cardFor('n1')!, 'dragstart');
    fire(groupFor('2026-12-22'), 'drop');
    await settle();

    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(0);
  });
});

describe('tag filter and period picker', () => {
  it('filters by tag chips from the tags resource', async () => {
    mountBoard({
      todos: [makeTodo('t1', { tags: ['urgent'] }), makeTodo('t2', { tags: [] })],
      tags: ['urgent'],
    });
    await settle();
    await waitFor(() => cardFor('t1') !== null);

    userEvent.click(container.querySelector('[data-tag="urgent"].ob-tag-filter')!);
    await settle();

    expect(cardFor('t1')).not.toBeNull();
    expect(cardFor('t2')).toBeNull();
  });

  it('queries the selected day range from the period picker', async () => {
    const now = new Date(2026, 11, 23);
    const fetchMock = mountBoard({ todos: [], now });
    await settle();
    await waitFor(() => container.querySelector('[data-period="day"]') !== null);

    userEvent.click(container.querySelector('[data-period="day"]')!);
    await settle();

    const rangeCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/api/todos?'),
    );
    expect(String(rangeCalls[rangeCalls.length - 1]![0])).toContain('start=2026-12-23');
    expect(String(rangeCalls[rangeCalls.length - 1]![0])).toContain('end=2026-12-23');
  });

  it('applies custom bounds through the Apply button', async () => {
    const fetchMock = mountBoard({ todos: [] });
    await settle();
    await waitFor(() => container.querySelector('[data-period="custom"]') !== null);

    userEvent.click(container.querySelector('[data-period="custom"]')!);
    await settle();
    const startInput = container.querySelector('.ob-board__custom-start') as HTMLInputElement;
    const endInput = container.querySelector('.ob-board__custom-end') as HTMLInputElement;
    startInput.value = '2026-11-01';
    startInput.dispatchEvent(new Event('input', { bubbles: true }));
    endInput.value = '2026-11-30';
    endInput.dispatchEvent(new Event('input', { bubbles: true }));
    userEvent.click(container.querySelector('.ob-board__custom-apply')!);
    await settle();

    const rangeCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/api/todos?'),
    );
    expect(String(rangeCalls[rangeCalls.length - 1]![0])).toContain('start=2026-11-01');
    expect(String(rangeCalls[rangeCalls.length - 1]![0])).toContain('end=2026-11-30');
  });
});

describe('activities and subtasks', () => {
  it('merges activity-only rows and shows per-date/per-context durations', async () => {
    mountBoard({
      todos: [makeTodo('t1', { due: '2026-12-22' })],
      activities: [
        makeTodo('t9', {
          due: '2026-12-30',
          active: { '2026-12-21T09:00:00.000Z': '2026-12-21T10:00:00.000Z' },
        }),
      ],
      timeZone: 'UTC',
    });
    await settle();
    await waitFor(() => container.querySelector('.ob-card--activity') !== null);

    expect(container.querySelector('.ob-card--activity')?.getAttribute('data-todo-id')).toBe('t9');
    const dateGroup = groupForDate('2026-12-21');
    expect(dateGroup?.querySelector('.ob-board__duration')?.textContent).toContain('1h');
    const column = container.querySelector('.ob-board__column[data-context="work"]');
    expect(column?.querySelector('header .ob-board__duration')?.textContent).toContain('1h');
  });

  it('shows the subtask indicator and lists children in the popover', async () => {
    mountBoard({
      todos: [makeTodo('p1')],
      children: [
        makeTodo('c1', { parentId: 'p1', title: 'child one' }),
        makeTodo('c2', {
          parentId: 'p1',
          title: 'child two',
          completed: '2026-12-22T10:00:00.000Z',
        }),
      ],
    });
    await settle();
    await waitFor(() => cardFor('p1') !== null);

    const indicator = await waitFor(() => {
      const element = cardFor('p1')!.querySelector<HTMLElement>('.ob-card__subtasks');
      return element && !element.hasAttribute('hidden') ? element : undefined;
    });
    expect(indicator?.textContent?.trim()).toBe('1/2');

    userEvent.click(indicator!);
    await settle();
    await waitFor(() => document.querySelector('.ob-subtasks') !== null);

    const overlay = document.querySelector('[data-o-overlay]');
    expect(overlay?.textContent).toContain('child one');
    expect(overlay?.querySelector('.ob-subtasks__item--done')).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(document.querySelector('.ob-subtasks')).toBeNull();
  });
});
