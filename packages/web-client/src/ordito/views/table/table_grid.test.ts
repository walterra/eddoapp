/**
 * Tests for the todo grid and its resource-backed controller.
 */
import { clearResourceCache, invalidateResources } from '@orditojs/core';
import { settle, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import {
  createTodoGrid,
  createTodoTableController,
  todosToTable,
  transferViewState,
} from './table_grid';

function makeTodo(id: string, title: string, overrides: Partial<Todo> = {}): Todo {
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
    ...overrides,
  };
}

const TODOS = [
  makeTodo('a', 'beta'),
  makeTodo('b', 'alpha'),
  makeTodo('c', 'gamma', { tags: ['urgent'] }),
];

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

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  clearResourceCache();
  vi.unstubAllGlobals();
});

describe('createTodoGrid', () => {
  it('maps todos into grid rows with the hidden row-id column', () => {
    const grid = createTodoGrid(TODOS);
    const rows = grid.rows.peek();

    expect(rows).toHaveLength(3);
    expect(rows[0]?.title).toBe('beta');
    expect(rows[0]?.tags).toEqual([]);
    expect(rows[0]?.['$rowId']).toBe(0);
  });

  it('builds a source table with one column per table column', () => {
    const source = todosToTable(TODOS);

    expect(source.rowCount).toBe(3);
    expect(source.columnNames).toEqual([
      'status',
      'id',
      'title',
      'due',
      'tags',
      'active',
      'subtasks',
      'context',
      'completed',
      'repeat',
      'link',
      'description',
      'actions',
    ]);
  });

  it('cycles sorting none -> asc -> desc -> none', () => {
    const grid = createTodoGrid(TODOS);

    grid.toggleSort('title');
    expect(grid.sortState.peek()).toEqual({ column: 'title', direction: 'asc' });
    expect(grid.rows.peek().map((row) => row.title)).toEqual(['alpha', 'beta', 'gamma']);

    grid.toggleSort('title');
    expect(grid.sortState.peek()).toEqual({ column: 'title', direction: 'desc' });
    expect(grid.rows.peek().map((row) => row.title)).toEqual(['gamma', 'beta', 'alpha']);

    grid.toggleSort('title');
    expect(grid.sortState.peek()).toBeNull();
    expect(grid.rows.peek().map((row) => row.title)).toEqual(['beta', 'alpha', 'gamma']);
  });

  it('keeps selection stable across sorting', () => {
    const grid = createTodoGrid(TODOS);
    grid.toggleRow(1);
    grid.toggleSort('title');

    expect(grid.rows.peek()[0]?.['$rowId']).toBe(1);
    expect(grid.isSelected(1)).toBe(true);
  });

  it('narrows rows with a per-column filter', () => {
    const grid = createTodoGrid(TODOS);
    grid.filters['title']!.set((value) => String(value).startsWith('a'));

    expect(grid.filteredCount.peek()).toBe(1);
    expect(grid.rows.peek().map((row) => row.title)).toEqual(['alpha']);
  });

  it('manages multi-selection', () => {
    const grid = createTodoGrid(TODOS);
    grid.toggleRow(0);
    grid.toggleRow(2);
    expect([...grid.selected.peek()].sort()).toEqual([0, 2]);

    grid.selectAll();
    expect([...grid.selected.peek()].sort()).toEqual([0, 1, 2]);

    grid.clearSelection();
    expect(grid.selected.peek().size).toBe(0);
  });

  it('windows rows by page and exposes a windowed source', () => {
    const grid = createTodoGrid(TODOS);
    grid.pageSize.set(2);
    grid.page.set(1);

    expect(grid.pageCount.peek()).toBe(2);
    expect(grid.rows.peek().map((row) => row.title)).toEqual(['gamma']);

    expect(grid.windowed.count()).toBe(3);
    expect(grid.windowed.slice(0, 2)).toHaveLength(2);
    expect(grid.windowed.slice(2, 3).map((row) => row.title)).toEqual(['gamma']);
  });
});

describe('transferViewState', () => {
  it('carries sort, page, filters and visibility onto the rebuilt grid', () => {
    const previous = createTodoGrid(TODOS);
    previous.toggleSort('due');
    previous.page.set(1);
    previous.filters['title']!.set((value) => String(value) !== 'beta');
    previous.columnVisibility['tags']!.set(false);

    const next = transferViewState(previous, createTodoGrid(TODOS));

    expect(next.sortState.peek()).toEqual({ column: 'due', direction: 'asc' });
    expect(next.page.peek()).toBe(1);
    expect(next.filteredCount.peek()).toBe(2);
    expect(next.rows.peek()[0]).not.toHaveProperty('tags');
  });

  it('drops selection because row indices are invalidated', () => {
    const previous = createTodoGrid(TODOS);
    previous.toggleRow(0);

    const next = transferViewState(previous, createTodoGrid(TODOS));

    expect(next.selected.peek().size).toBe(0);
  });
});

describe('createTodoTableController', () => {
  it('moves from loading to ready when the range resource settles', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: TODOS })),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');

    expect(controller.status.peek()).toBe('loading');
    await controller.refresh();
    await waitFor(() => controller.status.peek() === 'ready');
    await settle();

    expect(controller.filteredCount.peek()).toBe(3);
    expect(
      controller.grid
        .peek()
        .rows.peek()
        .map((row) => row.title),
    ).toEqual(['beta', 'alpha', 'gamma']);
    expect(controller.windowed.count()).toBe(3);
    controller.dispose();
  });

  it('reports errored status on failure and recovers on retry', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'boom' }, 500)),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();

    expect(controller.status.peek()).toBe('error');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: TODOS })),
    );
    await controller.refresh();
    await waitFor(() => controller.status.peek() === 'ready');
    await settle();

    expect(controller.grid.peek().rows.peek()).toHaveLength(3);
    controller.dispose();
  });

  it('rebuilds the grid on invalidation, preserving the sort', async () => {
    const renamed = TODOS.map((todo) => (todo._id === 'a' ? { ...todo, title: 'AAA' } : todo));
    let response = TODOS;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: response })),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();
    controller.grid.peek().toggleSort('title');

    response = renamed;
    invalidateResources(['todos', 'byDueDate']);
    await controller.refresh();
    await settle();

    const titles = controller.grid
      .peek()
      .rows.peek()
      .map((row) => row.title);
    expect(titles).toEqual(['AAA', 'alpha', 'gamma']);
    expect(controller.grid.peek().sortState.peek()).toEqual({
      column: 'title',
      direction: 'asc',
    });
    controller.dispose();
  });
  it('carries the selection across rebuilds by todo id', async () => {
    let response = TODOS;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: response })),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();

    controller.grid.peek().toggleRow(0);
    expect(controller.grid.peek().isSelected(0)).toBe(true);

    // Rebuild with a reordered list: "a" moves from index 0 to index 1.
    response = [TODOS[1]!, TODOS[0]!, TODOS[2]!];
    invalidateResources(['todos', 'byDueDate']);
    await controller.refresh();
    await settle();

    expect(controller.grid.peek().isSelected(1)).toBe(true);
    expect(controller.grid.peek().selected.peek().size).toBe(1);
    controller.dispose();
  });

  it('groups render items by context with per-context durations', async () => {
    const grouped = [
      makeTodo('a', 'beta', {
        context: 'work',
        active: { '2026-12-27T10:00:00.000Z': '2026-12-27T10:01:00.000Z' },
      }),
      makeTodo('b', 'alpha', { context: 'home' }),
      makeTodo('c', 'gamma', { context: 'work' }),
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: grouped })),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();

    const items = controller.grouped.slice(0, controller.grouped.count());
    const headers = items.filter((item) => item.kind === 'group');
    expect(headers.map((header) => (header as { context: string }).context)).toEqual([
      'home',
      'work',
    ]);
    const work = headers[1] as { duration: string; rowCount: number };
    expect(work.rowCount).toBe(2);
    expect(work.duration).toBe('1m');
    controller.dispose();
  });

  it('windows the grouped source across page boundaries', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: TODOS })),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();

    // 3 rows in one context: 1 header + 3 rows.
    expect(controller.grouped.count()).toBe(4);
    const first = controller.grouped.slice(0, 2);
    expect(first[0]?.kind).toBe('group');
    expect(first[1]?.kind).toBe('row');
    controller.dispose();
  });

  it('collapses a group to its header alone and expands it again', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: TODOS })),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();

    controller.grid.peek().toggleGroup('work');
    expect(controller.grouped.count()).toBe(1);
    expect(controller.grouped.slice(0, 1)[0]?.kind).toBe('group');

    controller.grid.peek().toggleGroup('work');
    expect(controller.grouped.count()).toBe(4);
    controller.dispose();
  });

  it('pages the windowed source by the grid page state', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: TODOS })),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();

    controller.grid.peek().pageSize.set(2);
    controller.grid.peek().page.set(1);

    expect(controller.windowed.count()).toBe(1);
    expect(controller.windowed.slice(0, 1)[0]?.title).toBe('gamma');
    controller.dispose();
  });

  it('ticks while a todo tracks time and stops when it does not', async () => {
    vi.useFakeTimers();
    try {
      let response = TODOS;
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => jsonResponse({ todos: response })),
      );
      const controller = createTodoTableController('2026-12-21', '2026-12-28');
      await controller.refresh();
      await settle();

      expect(controller.tick.peek()).toBeGreaterThan(0);
      const before = controller.tick.peek();
      vi.advanceTimersByTime(1000);
      expect(controller.tick.peek()).toBe(before);

      response = TODOS.map((todo) =>
        todo._id === 'a' ? { ...todo, active: { '2026-12-28T10:00:00.000Z': null } } : todo,
      );
      invalidateResources(['todos', 'byDueDate']);
      await controller.refresh();
      await settle();

      const ticking = controller.tick.peek();
      vi.advanceTimersByTime(1000);
      expect(controller.tick.peek()).not.toBe(ticking);

      controller.dispose();
      const disposed = controller.tick.peek();
      vi.advanceTimersByTime(5000);
      expect(controller.tick.peek()).toBe(disposed);
    } finally {
      vi.useRealTimers();
    }
  });

  it('loads subtask counts through the children resource', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/todos/children')) {
          return jsonResponse({
            todos: [
              makeTodo('c1', 'child one', { parentId: 'a' }),
              makeTodo('c2', 'child two', { parentId: 'a', completed: '2026-12-27' }),
            ],
          });
        }
        return jsonResponse({ todos: TODOS });
      }),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();
    await waitFor(() => controller.subtaskCounts.peek().size > 0);

    expect(controller.subtaskCounts.peek().get('a')).toEqual({ total: 2, completed: 1 });
    controller.dispose();
  });

  it('persists column visibility changes to the preferences endpoint', async () => {
    const requests: Array<{ url: string; body?: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push({ url: String(url), body: init?.body as string | undefined });
        return jsonResponse({ todos: TODOS });
      }),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();

    controller.setColumnVisible('tags', false);

    expect(controller.grid.peek().columnVisibility['tags']?.peek()).toBe(false);
    const save = requests.find((request) => request.url === '/api/users/preferences');
    expect(save?.body).toBeDefined();
    expect(JSON.parse(String(save?.body)).tableColumns).not.toContain('tags');
    controller.dispose();
  });

  it('applies a persisted column configuration on startup', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/users/profile')) {
          return jsonResponse({ preferences: { tableColumns: ['title', 'due'] } });
        }
        return jsonResponse({ todos: TODOS });
      }),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();
    await waitFor(() => controller.grid.peek().columnVisibility['title']?.peek() === true);

    expect(controller.grid.peek().columnVisibility['title']?.peek()).toBe(true);
    expect(controller.grid.peek().columnVisibility['tags']?.peek()).toBe(false);
    expect(controller.grid.peek().columnVisibility['due']?.peek()).toBe(true);
    controller.dispose();
  });

  it('honors an explicitly empty persisted column configuration', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/users/profile')) {
          return jsonResponse({ preferences: { tableColumns: [] } });
        }
        return jsonResponse({ todos: TODOS });
      }),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();
    await waitFor(() => controller.grid.peek().columnVisibility['title']?.peek() === false);

    expect(controller.grid.peek().columnVisibility['title']?.peek()).toBe(false);
    expect(controller.grid.peek().columnVisibility['actions']?.peek()).toBe(true);
    expect(controller.grid.peek().columnVisibility['id']?.peek()).toBe(false);
    controller.dispose();
  });

  it('exposes default column widths and persists overrides', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url) === '/api/users/preferences') {
          bodies.push(JSON.parse(String(init?.body)));
        }
        return jsonResponse({ todos: TODOS });
      }),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();

    expect(controller.columnWidth('title')).toBe(300);
    expect(controller.columnWidth('unknown')).toBe(120);

    controller.setColumnWidth('title', 420);
    expect(controller.columnWidth('title')).toBe(420);

    controller.setColumnWidth('due', 10);
    expect(controller.columnWidth('due')).toBe(40);

    const saves = bodies.filter((body) => body.tableColumnSizes !== undefined);
    expect(saves[saves.length - 1]?.tableColumnSizes).toEqual({ title: 420, due: 40 });
    controller.dispose();
  });

  it('restores persisted column widths on startup', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/users/profile')) {
          return jsonResponse({ preferences: { tableColumnSizes: { title: 420 } } });
        }
        return jsonResponse({ todos: TODOS });
      }),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();
    await waitFor(() => controller.columnWidth('title') === 420);

    expect(controller.columnWidths.peek().get('title')).toBe(420);
    expect(controller.columnWidth('due')).toBe(128);
    controller.dispose();
  });
});
