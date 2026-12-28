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
      'id',
      'title',
      'context',
      'tags',
      'due',
      'completed',
      'active',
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
});
