/**
 * Tests for the ordito todo table view.
 */
import type { Viewport } from '@orditojs/core';
import { clearResourceCache, signal } from '@orditojs/core';
import { render, settle, userEvent, waitFor, type RenderResult } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { createTodoTableController, type TodoTableController } from './table_grid';
import { todoTableView } from './table_view';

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
    (row) => row.querySelector('.cell-title')?.textContent ?? '',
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
});
