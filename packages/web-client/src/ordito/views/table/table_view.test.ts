/**
 * Tests for the ordito todo table view.
 */
import type { Viewport } from '@orditojs/core';
import { clearResourceCache, signal } from '@orditojs/core';
import { render, settle, userEvent, waitFor, type RenderResult } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { createTodoTableController, type TodoTableController } from './table_grid';
import { mountTodoTable, todoTableView } from './table_view';

function makeTodo(id: string, title: string): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: '2026-12-28',
    link: null,
    repeat: null,
    tags: [],
    title,
    version: 'alpha4',
  };
}

const TODOS = [makeTodo('a', 'beta'), makeTodo('b', 'alpha'), makeTodo('c', 'gamma')];

const MANY_TODOS = Array.from({ length: 40 }, (_, i) =>
  makeTodo(`2026-12-01T10:${String(i).padStart(2, '0')}:00.000Z`, `Seed todo ${i}`),
);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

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

/** Tall viewport: every test todo is inside the visible window. */
function makeViewport(): Viewport {
  return { scrollTop: signal(0), height: signal(400) };
}

function renderedTitles(container: Element): string[] {
  return [...container.querySelectorAll('.table-row')].map(
    (row) => row.querySelector('.cell-title')?.textContent?.trim() ?? '',
  );
}

let controller: TodoTableController | undefined;

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  controller = undefined;
});

afterEach(() => {
  controller?.dispose();
  clearResourceCache();
  vi.unstubAllGlobals();
});

async function mountView(todos: Todo[]): Promise<RenderResult> {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => jsonResponse({ todos })),
  );
  controller = createTodoTableController('2026-12-21', '2026-12-28');
  const result = render(() => todoTableView({ controller: controller!, viewport: makeViewport() }));
  return result;
}

describe('todoTableView', () => {
  it('shows a loading status, then renders one row per todo', async () => {
    const { container, dispose } = await mountView(TODOS);

    expect(container.querySelector('.table-status')?.textContent).toBe('Loading todos...');
    await waitFor(() => container.querySelectorAll('.table-row').length === 3);

    expect(renderedTitles(container)).toEqual(['beta', 'alpha', 'gamma']);
    expect(container.querySelector('.table-status')?.textContent).toBe('');
    dispose();
  });

  it('exposes table rows with cell children', async () => {
    const { container, dispose } = await mountView(TODOS);
    await waitFor(() => container.querySelectorAll('.table-row').length === 3);

    expect(container.querySelector('[role="table"]')?.getAttribute('aria-label')).toBe('Todos');
    expect(container.querySelector('.table-rows')?.getAttribute('role')).toBe('rowgroup');
    for (const row of container.querySelectorAll('[role="row"]')) {
      expect(row.children.length).toBeGreaterThan(0);
      for (const child of row.children) {
        expect(['cell', 'columnheader']).toContain(child.getAttribute('role'));
      }
    }
    dispose();
  });

  it('reorders rows when a header click toggles the sort', async () => {
    const { container, dispose } = await mountView(TODOS);
    await waitFor(() => container.querySelectorAll('.table-row').length === 3);

    const header = container.querySelector<HTMLElement>('.table-sort[data-column="title"]')!;
    await userEvent.click(header);
    await settle();

    expect(renderedTitles(container)).toEqual(['alpha', 'beta', 'gamma']);
    expect(header.textContent).toContain('\u25B2');

    await userEvent.click(header);
    await settle();
    expect(renderedTitles(container)).toEqual(['gamma', 'beta', 'alpha']);
    dispose();
  });

  it('narrows rows when a column filter is set', async () => {
    const { container, dispose } = await mountView(TODOS);
    await waitFor(() => container.querySelectorAll('.table-row').length === 3);

    controller!.grid.peek().filters['title']!.set((value) => String(value).startsWith('a'));
    await settle();

    expect(renderedTitles(container)).toEqual(['alpha']);
    dispose();
  });

  it('shows the empty state when the range holds no todos', async () => {
    const { container, dispose } = await mountView([]);
    await waitFor(
      () => container.querySelector('.table-status')?.textContent === 'No todos found.',
    );

    expect(container.querySelectorAll('.table-row')).toHaveLength(0);
    dispose();
  });

  it('expands a row into its subtask rows and collapses again', async () => {
    const parent = makeTodo('a', 'beta');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/todos/children')) {
          return jsonResponse({
            todos: [
              { ...makeTodo('a1', 'child one'), parentId: 'a' },
              { ...makeTodo('a2', 'child two'), parentId: 'a', completed: '2026-12-20' },
            ],
          });
        }
        return jsonResponse({ todos: [parent, makeTodo('b', 'alpha')] });
      }),
    );
    controller = createTodoTableController('2026-12-21', '2026-12-28');
    const { container, dispose } = render(() =>
      todoTableView({ controller: controller!, viewport: makeViewport() }),
    );
    await waitFor(() => container.querySelectorAll('.table-row').length === 2);
    await waitFor(() => container.querySelector('.table-expand') !== null);

    const toggle = container.querySelector<HTMLElement>(
      '.table-row[data-todo-id="a"] .table-expand',
    )!;
    await userEvent.click(toggle);
    await waitFor(() => container.querySelector('.table-row--child[data-todo-id="a1"]') !== null);

    const childRows = [...container.querySelectorAll('.table-row--child')];
    expect(childRows.map((row) => row.getAttribute('data-depth'))).toEqual(['1', '1']);
    expect(renderedTitles(container)).toContain('child one');
    expect(
      controller!.expansion.childrenByParent
        .peek()
        .get('a')
        ?.map((todo) => todo._id),
    ).toEqual(['a1', 'a2']);

    await userEvent.click(
      container.querySelector<HTMLElement>('.table-row[data-todo-id="a"] .table-expand')!,
    );
    await waitFor(() => container.querySelector('.table-row--child') === null);
    dispose();
  });

  it('binds column widths onto the header and the row cells', async () => {
    const { container, dispose } = await mountView(TODOS);
    await waitFor(() => container.querySelectorAll('.table-row').length === 3);

    const titleHeader = [...container.querySelectorAll<HTMLElement>('.table-header-cell')].find(
      (cell) => cell.querySelector('[data-column="title"]') !== null,
    )!;
    expect(titleHeader.style.width).toBe('300px');

    controller!.setColumnWidth('title', 420);
    await settle();

    expect(titleHeader.style.width).toBe('420px');
    const wrapped = container.querySelector<HTMLElement>('.table-cell-wrap')!;
    expect(wrapped.style.width).not.toBe('');
    dispose();
  });

  it('renders the repeat, link and description columns', async () => {
    const enriched = [
      { ...makeTodo('a', 'beta'), repeat: 7, link: 'https://example.com/x', description: 'notes' },
      makeTodo('b', 'alpha'),
    ];
    const { container, dispose } = await mountView(enriched);
    await waitFor(() => container.querySelectorAll('.table-row').length === 2);

    const first = container.querySelector<HTMLElement>('.table-row')!;
    expect(first.querySelector('.cell-repeat')?.textContent?.trim()).toBe('7 days');
    const link = first.querySelector<HTMLAnchorElement>('.cell-link')!;
    expect(link.getAttribute('href')).toBe('https://example.com/x');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(first.querySelector('.cell-description')?.textContent?.trim()).toBe('notes');

    const second = container.querySelectorAll<HTMLElement>('.table-row')[1]!;
    expect(second.querySelector('.cell-repeat')?.textContent?.trim()).toBe('-');
    expect(second.querySelector('.cell-link')?.textContent?.trim()).toBe('-');
    expect(second.querySelector('.cell-description')?.textContent?.trim()).toBe('-');
    dispose();
  });

  it('shows the error state and recovers through retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'boom' }, 500)),
    );
    controller = createTodoTableController('2026-12-21', '2026-12-28');
    const { container, dispose } = render(() =>
      todoTableView({ controller: controller!, viewport: makeViewport() }),
    );

    await waitFor(
      () => container.querySelector('.table-status')?.textContent === 'Failed to load todos.',
    );
    expect(container.querySelector('.table-retry')?.className).toBe('table-retry');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: TODOS })),
    );
    await userEvent.click(container.querySelector<HTMLElement>('.table-retry')!);
    await waitFor(() => container.querySelectorAll('.table-row').length === 3);

    expect(renderedTitles(container)).toEqual(['beta', 'alpha', 'gamma']);
    dispose();
  });
  it('renders context group headers with per-context durations', async () => {
    const mixed = [
      makeTodo('a', 'beta'),
      {
        ...makeTodo('b', 'alpha'),
        context: 'home',
        active: { '2026-12-27T10:00:00.000Z': '2026-12-27T10:01:30.000Z' },
      },
      { ...makeTodo('c', 'gamma'), context: 'home' },
    ];
    const { container, dispose } = await mountView(mixed);
    await waitFor(() => container.querySelectorAll('.table-row').length === 3);

    const headers = [...container.querySelectorAll('.table-group')].map((header) =>
      header.getAttribute('data-context'),
    );
    expect(headers).toEqual(['home', 'work']);
    const homeDuration = container.querySelector<HTMLElement>(
      '.table-group[data-context="home"] .table-group-duration',
    );
    expect(homeDuration?.textContent).toBe('1m');
    dispose();
  });

  it('shows a live formatted duration in the active column', async () => {
    const tracking = [
      { ...makeTodo('a', 'beta'), active: { '2026-12-28T10:00:00.000Z': null } },
      makeTodo('b', 'alpha'),
    ];
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => jsonResponse({ todos: tracking })),
      );
      controller = createTodoTableController('2026-12-21', '2026-12-28');
      const { container, dispose } = render(() =>
        todoTableView({ controller: controller!, viewport: makeViewport() }),
      );
      await waitFor(() => container.querySelectorAll('.table-row').length === 2);

      const activeCells = [...container.querySelectorAll('.cell-active')].map((cell) =>
        cell.textContent?.trim(),
      );
      expect(activeCells[1]).toBe('0m');
      // Clock-independent: the running tracker formats to whatever unit
      // (m/h) the elapsed duration reaches.
      expect(activeCells[0]).toMatch(/\d+[mh]/);

      const shown = activeCells[0];
      vi.advanceTimersByTime(61000);
      await settle();
      expect(container.querySelector('.cell-active')?.textContent?.trim()).not.toBe(shown);
      dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('selects all rows through the header checkbox', async () => {
    const { container, dispose } = await mountView(TODOS);
    await waitFor(() => container.querySelectorAll('.table-row').length === 3);

    await userEvent.click(container.querySelector<HTMLElement>('.table-select-all')!);
    await settle();

    expect(controller!.grid.peek().selected.peek().size).toBe(3);
    expect(
      container.querySelector<HTMLElement>('.table-select-all')?.getAttribute('aria-checked'),
    ).toBe('true');
    dispose();
  });

  it('toggles a row selection through the row checkbox', async () => {
    const { container, dispose } = await mountView(TODOS);
    await waitFor(() => container.querySelectorAll('.table-row').length === 3);

    await userEvent.click(container.querySelector<HTMLElement>('.table-select')!);
    await settle();

    expect(controller!.grid.peek().selected.peek().size).toBe(1);
    expect(container.querySelector('.table-toolbar')?.className).not.toContain(
      'table-toolbar-hidden',
    );
    dispose();
  });

  it('keeps rows rendering with unique keys when the id column is hidden', async () => {
    const { container, dispose } = await mountView(MANY_TODOS);
    await waitFor(() => container.querySelectorAll('.table-row').length > 0);

    controller!.setColumnVisible('id', false);
    await settle();

    expect(container.querySelector('.table-error')).toBeNull();
    const rows = [...container.querySelectorAll('.table-row')];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.getAttribute('data-todo-id')).toMatch(/^2026-12-01T10:/);
    }
    dispose();
  });

  it('keeps rows rendering when several read columns are hidden', async () => {
    const { container, dispose } = await mountView(MANY_TODOS);
    await waitFor(() => container.querySelectorAll('.table-row').length > 0);

    controller!.setColumnVisible('id', false);
    controller!.setColumnVisible('title', false);
    controller!.setColumnVisible('tags', false);
    await settle();

    expect(container.querySelector('.table-error')).toBeNull();
    expect(container.querySelectorAll('.table-row').length).toBeGreaterThan(0);
    dispose();
  });

  it('expands a subtask row while the id column is hidden', async () => {
    const parent = makeTodo('a', 'beta');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/todos/children')) {
          return jsonResponse({ todos: [{ ...makeTodo('a1', 'child one'), parentId: 'a' }] });
        }
        return jsonResponse({ todos: [parent, makeTodo('b', 'alpha')] });
      }),
    );
    controller = createTodoTableController('2026-12-21', '2026-12-28');
    const { container, dispose } = render(() =>
      todoTableView({ controller: controller!, viewport: makeViewport() }),
    );
    await waitFor(() => container.querySelectorAll('.table-row').length === 2);
    controller!.setColumnVisible('id', false);
    await settle();
    await waitFor(() => container.querySelector('.table-expand') !== null);

    const toggle = container.querySelector<HTMLElement>(
      '.table-row[data-todo-id="a"] .table-expand',
    )!;
    await userEvent.click(toggle);

    expect(container.querySelector('.table-error')).toBeNull();
    await waitFor(() => container.querySelector('.table-row--child[data-todo-id="a1"]') !== null);
    dispose();
  });

  it('mounts into a real container through mountTodoTable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: TODOS })),
    );
    controller = createTodoTableController('2026-12-21', '2026-12-28');
    const el = document.createElement('div');
    document.body.append(el);

    const unmount = mountTodoTable(el, { controller });
    await waitFor(() => el.querySelectorAll('.table-row').length === 3);

    expect(el.querySelector('.table-scroll')).not.toBeNull();
    expect(el.querySelectorAll('.table-row')).toHaveLength(3);

    // mount() keeps DOM nodes; dispose stops the bindings and listeners.
    unmount();
    await userEvent.click(el.querySelector<HTMLElement>('.table-sort[data-column="title"]')!);
    await settle();
    expect(controller!.grid.peek().sortState.peek()).toBeNull();
    el.remove();
  });
});
