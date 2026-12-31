/**
 * Tests for the ordito board view: rendering, optimistic mutations
 * with the error banner, pointer drag-and-drop, the keyboard move fallback,
 * read-only activity rows, and the card download/link affordances. The
 * board renders no internal header; the toolbar filter bar owns range and
 * filter controls.
 * Modeled on todo_resources.test.ts: mocked localStorage + global fetch,
 * keyed cache assertions via peekResource.
 */
import { clearResourceCache, peekResource, signal } from '@orditojs/core';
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
      todos: [
        makeTodo('t1', {
          active: { '2026-12-22T10:00:00.000Z': null },
          due: '2026-12-22',
        }),
        makeTodo('t2'),
      ],
      activeIds: ['t1'],
    });
    await settle();
    // The active-ids resource loads lazily with the card bindings; wait for
    // t1's timer indicator to reflect its loaded active state before asserting.
    await waitFor(
      () => cardFor('t1')?.querySelector('.ob-card__timer')?.hasAttribute('hidden') === false,
    );

    expect(cardFor('t1')?.querySelector('.ob-card__timer')?.hasAttribute('hidden')).toBe(false);
    expect(cardFor('t1')?.querySelector('.ob-card__timer')?.textContent?.trim()).toMatch(/^\d/);
    expect(cardFor('t2')?.querySelector('.ob-card__timer')?.hasAttribute('hidden')).toBe(true);
  });

  it('renders no internal header: the toolbar filter bar owns range and filters', async () => {
    mountBoard({ todos: [makeTodo('h1', { context: 'work' })], contexts: ['work'], tags: ['x'] });
    await settle();
    await waitFor(() => container.querySelector('.ob-board__columns') !== null);

    expect(container.querySelector('.ob-board__header')).toBeNull();
    expect(container.querySelector('[data-period]')).toBeNull();
    expect(container.querySelector('[data-status]')).toBeNull();
    expect(container.querySelector('.ob-context-filter')).toBeNull();
    expect(container.querySelector('.ob-tag-filter')).toBeNull();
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

  it('disables the timer button until the pending toggle settles', async () => {
    let resolvePut: ((response: Response) => void) | undefined;
    mountBoard({
      todos: [makeTodo('t1')],
      put: () =>
        new Promise<Response>((resolve) => {
          resolvePut = resolve;
        }),
    });
    await settle();
    await waitFor(() => cardFor('t1') !== null);

    userEvent.click(cardFor('t1')!.querySelector('.ob-card__timer-button')!);
    await waitFor(
      () =>
        cardFor('t1')?.querySelector('.ob-card__timer-button')?.hasAttribute('disabled') === true,
    );
    await waitFor(() => resolvePut !== undefined);
    resolvePut?.(jsonResponse(makeTodo('t1')));
    await waitFor(
      () =>
        cardFor('t1')?.querySelector('.ob-card__timer-button')?.hasAttribute('disabled') === false,
    );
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

  it('reports move failures in the error banner', async () => {
    mountBoard({
      todos: [makeTodo('f1', { due: '2026-12-22' }), makeTodo('f2', { due: '2026-12-23' })],
      put: () => jsonResponse({ error: 'conflict' }, 409),
    });
    await settle();
    await waitFor(() => cardFor('f1') !== null);

    fire(cardFor('f1')!, 'dragstart');
    fire(groupFor('2026-12-23'), 'drop');
    await waitFor(() => container.querySelector('.ob-board__error:not([hidden])') !== null);

    const banner = container.querySelector('.ob-board__error')!;
    expect(banner.getAttribute('role')).toBe('alert');
    expect(banner.textContent).toContain('Could not move todo');
    expect(banner.textContent).toContain('conflict');
  });
});

describe('keyboard drag-and-drop fallback', () => {
  const press = (element: Element, key: string): void => {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  };

  it('grabs a card with Space and marks the grabbed state', async () => {
    mountBoard({ todos: [makeTodo('k1', { context: 'work', due: '2026-12-22' })] });
    await settle();
    await waitFor(() => cardFor('k1') !== null);

    const card = cardFor('k1')!;
    expect(card.hasAttribute('tabindex')).toBe(true);
    expect(card.getAttribute('draggable')).toBe('true');

    press(card, ' ');
    await settle();
    expect(card.classList.contains('ob-card--grabbed')).toBe(true);
    expect(card.getAttribute('aria-grabbed')).toBe('true');
  });

  it('walks drop zones with arrows and commits the move with Enter', async () => {
    const fetchMock = mountBoard({
      todos: [
        makeTodo('k2', { context: 'work', due: '2026-12-22' }),
        makeTodo('k3', { context: 'home', due: '2026-12-22' }),
      ],
    });
    await settle();
    await waitFor(() => cardFor('k2') !== null);

    const card = cardFor('k2')!;
    const homeHeader = container.querySelector('.ob-board__column[data-context="home"] header')!;
    const homeGroup = container.querySelector(
      '.ob-board__date-group[data-context="home"][data-date="2026-12-22"]',
    )!;

    press(card, ' ');
    await settle();

    // Zones walk in document order: home column comes first (context sort).
    press(card, 'ArrowRight');
    await settle();
    expect(homeHeader.classList.contains('ob-board__drop-target')).toBe(true);

    press(card, 'ArrowRight');
    await settle();
    expect(homeGroup.classList.contains('ob-board__drop-target')).toBe(true);
    expect(homeHeader.classList.contains('ob-board__drop-target')).toBe(false);

    press(card, 'Enter');
    await settle();

    expect(card.getAttribute('aria-grabbed')).toBeNull();
    const putCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(putCall).toBeDefined();
    const body = JSON.parse(String(putCall![1]?.body)) as Todo;
    expect(body.context).toBe('home');
  });

  it('cancels the grab with Escape without touching the server', async () => {
    const fetchMock = mountBoard({ todos: [makeTodo('k4', { context: 'work' })] });
    await settle();
    await waitFor(() => cardFor('k4') !== null);

    const card = cardFor('k4')!;
    press(card, ' ');
    press(card, 'ArrowRight');
    press(card, 'Escape');
    await settle();

    expect(card.getAttribute('aria-grabbed')).toBeNull();
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(0);
  });

  it('skips the server call when the commit lands on the source group', async () => {
    const fetchMock = mountBoard({
      todos: [makeTodo('k5', { context: 'work', due: '2026-12-22' })],
    });
    await settle();
    await waitFor(() => cardFor('k5') !== null);

    const card = cardFor('k5')!;
    press(card, ' ');
    press(card, 'ArrowRight'); // work header
    press(card, 'ArrowRight'); // work 2026-12-22 group
    press(card, 'Enter');
    await settle();

    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(0);
  });

  it('does not grab the card when Enter or Space is pressed on an inner button', async () => {
    mountBoard({ todos: [makeTodo('k6')] });
    await settle();
    await waitFor(() => cardFor('k6') !== null);

    const card = cardFor('k6')!;
    // Regression guard: keys pressed on nested controls belong to the
    // control, never to the card's keyboard grab (@orditojs/core 0.11.0).
    press(card.querySelector('[role="checkbox"]')!, 'Enter');
    press(card.querySelector('[role="checkbox"]')!, ' ');
    await settle();

    expect(card.getAttribute('aria-grabbed')).toBeNull();
    expect(card.classList.contains('ob-card--grabbed')).toBe(false);
  });
});

describe('error banner', () => {
  const banner = (): HTMLElement | null => container.querySelector('.ob-board__error');

  it('is hidden while no mutation has failed', async () => {
    mountBoard({ todos: [makeTodo('a1')] });
    await settle();
    await waitFor(() => cardFor('a1') !== null);

    expect(banner()?.hasAttribute('hidden')).toBe(true);
    expect(banner()?.getAttribute('role')).toBe('alert');
  });

  it('surfaces completion toggle failures and dismisses', async () => {
    mountBoard({
      todos: [makeTodo('a2')],
      put: () => jsonResponse({ error: 'conflict' }, 409),
    });
    await settle();
    await waitFor(() => cardFor('a2') !== null);

    userEvent.click(cardFor('a2')!.querySelector('[role="checkbox"]')!);
    await waitFor(() => banner()?.hasAttribute('hidden') === false);

    expect(banner()?.textContent).toContain('Could not update todo');
    expect(banner()?.textContent).toContain('conflict');

    userEvent.click(banner()!.querySelector('.ob-board__error-dismiss')!);
    await settle();
    expect(banner()?.hasAttribute('hidden')).toBe(true);
  });

  it('surfaces time tracking failures', async () => {
    mountBoard({
      todos: [makeTodo('a3')],
      put: () => jsonResponse({ error: 'storage full' }, 507),
    });
    await settle();
    await waitFor(() => cardFor('a3') !== null);

    userEvent.click(cardFor('a3')!.querySelector('.ob-card__timer-button')!);
    await waitFor(() => banner()?.hasAttribute('hidden') === false);

    expect(banner()?.textContent).toContain('Could not update time tracking');
    expect(banner()?.textContent).toContain('storage full');
  });
});

describe('read-only activity rows', () => {
  it('offers no todo-only interactions on activity-only rows', async () => {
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

    const row = container.querySelector('.ob-card--activity')!;
    expect(row.querySelector('[role="checkbox"]')).toBeNull();
    expect(row.querySelector('.ob-card__timer-button')).toBeNull();
    expect(row.querySelector('.ob-card__subtasks')).toBeNull();
    expect(row.hasAttribute('draggable')).toBe(false);
    expect(row.hasAttribute('tabindex')).toBe(false);
    expect(row.hasAttribute('data-o-draggable')).toBe(false);
  });
});

describe('card affordances', () => {
  it('shows an external-link button only on todos carrying a link', async () => {
    mountBoard({
      todos: [makeTodo('l1', { link: 'https://example.com' }), makeTodo('l2')],
    });
    await settle();
    await waitFor(() => cardFor('l1') !== null);

    const link = cardFor('l1')!.querySelector('.ob-card__link') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('https://example.com');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer');
    expect(cardFor('l2')!.querySelector('.ob-card__link')).toBeNull();
  });

  it('exposes a download-json link carrying the range todos', async () => {
    mountBoard({ todos: [makeTodo('x1', { title: 'One todo' })] });
    await settle();
    await waitFor(() => cardFor('x1') !== null);

    const anchor = container.querySelector('.ob-board__download') as HTMLAnchorElement;
    expect(anchor.getAttribute('download')).toBe('todos.json');
    const href = anchor.getAttribute('href') ?? '';
    expect(href.startsWith('data:text/json;charset=utf-8,')).toBe(true);
    const todos = JSON.parse(decodeURIComponent(href.replace('data:text/json;charset=utf-8,', '')));
    expect(todos[0].title).toBe('One todo');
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

describe('empty-state distinction', () => {
  /** Mounts the board with a controllable /api/todos response. */
  function mountWithTodoFetch(response: () => Promise<Response> | Response): void {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/todos?')) return response();
      if (url.endsWith('/contexts')) return jsonResponse({ contexts: [] });
      if (url.endsWith('/tags')) return jsonResponse({ tags: [] });
      if (url.endsWith('/active')) return jsonResponse({ ids: [] });
      if (url.includes('/api/todos/activities')) return jsonResponse({ todos: [] });
      if (url.includes('/api/todos/children')) return jsonResponse({ todos: [] });
      return new Response(null, { status: 204 });
    });
    vi.stubGlobal('fetch', fetchMock);
    dispose = mount(container, { range: RANGE, live: false });
  }

  /** Mounts the board with the given filter sources. */
  function mountFilteredTodoFetch(
    response: () => Promise<Response> | Response,
    contexts: readonly string[],
  ): void {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/todos?')) return response();
        if (url.endsWith('/contexts')) return jsonResponse({ contexts: [] });
        if (url.endsWith('/tags')) return jsonResponse({ tags: [] });
        if (url.endsWith('/active')) return jsonResponse({ ids: [] });
        if (url.includes('/api/todos/activities')) return jsonResponse({ todos: [] });
        if (url.includes('/api/todos/children')) return jsonResponse({ todos: [] });
        return new Response(null, { status: 204 });
      }),
    );
    dispose = mount(container, {
      range: RANGE,
      live: false,
      filters: { contexts: signal(contexts) },
    });
  }

  const visibleNotice = (): HTMLElement | undefined => {
    const element = container.querySelector<HTMLElement>('[data-testid="board-empty"]');
    return element && !element.hasAttribute('hidden') ? element : undefined;
  };

  it('shows a loading notice while the first fetch is inflight', async () => {
    let release: (() => void) | undefined;
    mountWithTodoFetch(
      () =>
        new Promise<Response>((resolve) => {
          release = () => resolve(jsonResponse({ todos: [] }));
        }),
    );
    const notice = await waitFor(() => visibleNotice());
    expect(notice?.querySelector('strong')?.textContent?.trim()).toBe('Loading todos\u2026');

    release?.();
    await settle();
    // Settled empty data keeps the notice, but its text says "empty", not
    // "loading": the range genuinely has no todos.
    await waitFor(
      () => visibleNotice()?.querySelector('strong')?.textContent?.trim() === 'No todos found',
    );
    expect(visibleNotice()?.querySelector('span')?.textContent?.trim()).toBe(
      'Get started by adding your first todo above.',
    );
  });

  it('shows an error notice when the first fetch fails', async () => {
    mountWithTodoFetch(() => Promise.reject(new Error('boom')));
    const notice = await waitFor(() =>
      visibleNotice()?.textContent?.trim() === 'Could not load todos for this range.'
        ? visibleNotice()
        : undefined,
    );
    expect(notice?.textContent?.trim()).toBe('Could not load todos for this range.');
  });

  it('shows the empty notice for a genuinely empty range', async () => {
    mountWithTodoFetch(() => Promise.resolve(jsonResponse({ todos: [] })));
    await settle();
    await waitFor(
      () => visibleNotice()?.querySelector('strong')?.textContent?.trim() === 'No todos found',
    );
  });

  it('switches the empty-notice description when filters are active', async () => {
    mountFilteredTodoFetch(() => Promise.resolve(jsonResponse({ todos: [] })), ['ghost']);
    await settle();
    await waitFor(
      () =>
        visibleNotice()?.querySelector('span')?.textContent?.trim() ===
        'Try adjusting your filters or select a different time range.',
    );
  });
});
