/**
 * Tests for the selection checkbox and bulk toolbar.
 */
import { html } from '@orditojs/core';
import { render, settle, userEvent, type RenderResult } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { bulkToolbar, rowIdOf, selectedTodos, selectionCell } from './selection_bar';
import type { TodoTableController } from './table_grid';
import { createTodoGrid } from './table_grid';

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

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

const TODOS = [makeTodo('a', 'alpha'), makeTodo('b', 'beta'), makeTodo('c', 'gamma')];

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

let result: RenderResult | undefined;

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  result = undefined;
});

afterEach(() => {
  result?.dispose();
  vi.unstubAllGlobals();
});

function fakeController(): {
  controller: TodoTableController;
  grid: ReturnType<typeof createTodoGrid>;
} {
  const grid = createTodoGrid(TODOS);
  const controller = {
    grid: () => grid,
    todoAt: (rowId: number) => TODOS[rowId],
  } as unknown as TodoTableController;
  return { controller, grid };
}

describe('selectedTodos / rowIdOf', () => {
  it('maps selected row ids onto todos', () => {
    const { controller, grid } = fakeController();
    grid.toggleRow(0);
    grid.toggleRow(2);

    expect(selectedTodos(controller).map((todo) => todo._id)).toEqual(['a', 'c']);
    expect(rowIdOf({ $rowId: 1 })).toBe(1);
  });
});

describe('selectionCell', () => {
  it('toggles the row selection and reflects the state', async () => {
    const { controller, grid } = fakeController();
    result = render(() => html`${selectionCell(controller, { $rowId: 1 })}`);

    const checkbox = result.container.querySelector<HTMLElement>('.table-select')!;
    expect(checkbox.getAttribute('aria-checked')).toBe('false');

    await userEvent.click(checkbox);
    await settle();

    expect(grid.isSelected(1)).toBe(true);
    expect(checkbox.getAttribute('aria-checked')).toBe('true');
    expect(checkbox.className).toContain('table-select--on');
  });
});

describe('bulkToolbar', () => {
  it('hides itself while nothing is selected', async () => {
    const { controller } = fakeController();
    result = render(() => html`${bulkToolbar(controller)}`);
    await settle();

    expect(result.container.querySelector('.table-toolbar')?.className).toContain(
      'table-toolbar-hidden',
    );
  });

  it('completes all selected incomplete todos', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return jsonResponse(TODOS[0]);
      }),
    );
    const { controller, grid } = fakeController();
    grid.toggleRow(0);
    grid.toggleRow(1);
    result = render(() => html`${bulkToolbar(controller)}`);
    await settle();

    expect(result.container.querySelector('.table-toolbar-count')?.textContent).toBe('2 selected');

    await userEvent.click(result.container.querySelector<HTMLElement>('.table-toolbar-complete')!);
    await settle();

    expect(bodies).toHaveLength(2);
    expect(bodies.every((body) => body.completed !== null)).toBe(true);
  });

  it('deletes the selection after confirmation and clears it', async () => {
    const methods: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        methods.push(init?.method ?? 'GET');
        return jsonResponse({});
      }),
    );
    const { controller, grid } = fakeController();
    grid.toggleRow(0);
    result = render(() => html`${bulkToolbar(controller)}`);
    await settle();

    await userEvent.click(result.container.querySelector<HTMLElement>('.table-toolbar-delete')!);
    await settle();

    const confirm = [...document.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Delete',
    );
    await userEvent.click(confirm!);
    await settle();

    expect(methods).toContain('DELETE');
    expect(grid.selected.peek().size).toBe(0);
  });

  it('clears the selection on demand', async () => {
    const { controller, grid } = fakeController();
    grid.selectAll();
    result = render(() => html`${bulkToolbar(controller)}`);
    await settle();

    await userEvent.click(result.container.querySelector<HTMLElement>('.table-toolbar-clear')!);
    await settle();

    expect(grid.selected.peek().size).toBe(0);
  });

  it('sets the bulk due date on incomplete selected todos', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        urls.push(String(url));
        return jsonResponse(TODOS[0]);
      }),
    );
    const { controller, grid } = fakeController();
    grid.toggleRow(0);
    grid.toggleRow(1);
    result = render(() => html`${bulkToolbar(controller)}`);
    await settle();

    const input = result.container.querySelector<HTMLInputElement>('.table-toolbar-due')!;
    input.value = '2027-01-15';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await userEvent.click(result.container.querySelector<HTMLElement>('.table-toolbar-due-apply')!);
    await settle();

    expect(bodies).toHaveLength(2);
    expect(bodies.every((body) => body.due === '2027-01-15')).toBe(true);
    // Server-managed fields stay out of the body; the todo id rides in the URL.
    expect(urls.map((url) => new URL(url, 'http://localhost').pathname)).toEqual([
      '/api/todos/a',
      '/api/todos/b',
    ]);
  });

  it('skips todos that already carry the bulk due date', async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return jsonResponse(TODOS[0]);
      }),
    );
    const sameDue = [makeTodo('a', 'alpha', { due: '2027-01-15' }), makeTodo('b', 'beta')];
    const grid = createTodoGrid(sameDue);
    const controller = {
      grid: () => grid,
      todoAt: (rowId: number) => sameDue[rowId],
    } as unknown as TodoTableController;
    grid.toggleRow(0);
    grid.toggleRow(1);
    result = render(() => html`${bulkToolbar(controller)}`);
    await settle();

    const input = result.container.querySelector<HTMLInputElement>('.table-toolbar-due')!;
    input.value = '2027-01-15';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await userEvent.click(result.container.querySelector<HTMLElement>('.table-toolbar-due-apply')!);
    await settle();

    expect(urls).toHaveLength(1);
    expect(new URL(urls[0] ?? '', 'http://localhost').pathname).toBe('/api/todos/b');
  });
});
