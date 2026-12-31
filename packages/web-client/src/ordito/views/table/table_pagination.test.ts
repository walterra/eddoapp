/**
 * Tests for the pagination controls.
 */
import { html } from '@orditojs/core';
import { render, settle, userEvent, waitFor, type RenderResult } from '@orditojs/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import type { TodoTableController } from './table_grid';
import { createTodoGrid } from './table_grid';
import { PAGE_SIZES, tablePagination } from './table_pagination';

function fakeController(rowCount: number): {
  controller: TodoTableController;
  grid: ReturnType<typeof createTodoGrid>;
} {
  const rows = Array.from({ length: rowCount }, (_, index) => `todo-${index}`);
  const grid = createTodoGrid(
    rows.map((title, index) => ({
      _id: `id-${index}`,
      _rev: '1',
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
    })),
  );
  const controller = { grid: () => grid } as unknown as TodoTableController;
  return { controller, grid };
}

let result: RenderResult | undefined;

afterEach(() => {
  result?.dispose();
  result = undefined;
});

describe('tablePagination', () => {
  it('hides itself while the filtered set fits one page', async () => {
    const { controller } = fakeController(3);
    result = render(() => html`${tablePagination(controller)}`);
    await settle();

    const bar = result.container.querySelector('.table-pagination');
    expect(bar?.className).toContain('table-pagination-hidden');
  });

  it('steps pages with prev/next and reflects the page in the label', async () => {
    const { controller, grid } = fakeController(10);
    grid.pageSize.set(4);
    result = render(() => html`${tablePagination(controller)}`);
    await waitFor(() => result?.container.querySelector('.table-page-label'));

    expect(result.container.querySelector('.table-page-label')?.textContent).toBe('Page 1 of 3');

    await userEvent.click(result.container.querySelector<HTMLElement>('.table-page-next')!);
    await settle();
    expect(grid.page.peek()).toBe(1);
    expect(result.container.querySelector('.table-page-label')?.textContent).toBe('Page 2 of 3');

    await userEvent.click(result.container.querySelector<HTMLElement>('.table-page-prev')!);
    await settle();
    expect(grid.page.peek()).toBe(0);
  });

  it('clamps stepping at the last page', async () => {
    const { controller, grid } = fakeController(5);
    grid.pageSize.set(2);
    result = render(() => html`${tablePagination(controller)}`);
    await settle();

    const next = result.container.querySelector<HTMLElement>('.table-page-next')!;
    await userEvent.click(next);
    await userEvent.click(next);
    await userEvent.click(next);
    await settle();

    expect(grid.page.peek()).toBe(2);
  });

  it('changes the page size and resets to the first page', async () => {
    const { controller, grid } = fakeController(10);
    grid.pageSize.set(2);
    grid.page.set(3);
    result = render(() => html`${tablePagination(controller)}`);
    await settle();

    const select = result.container.querySelector<HTMLSelectElement>('.table-page-size')!;
    await userEvent.select(select, '100');
    await settle();

    expect(grid.pageSize.peek()).toBe(100);
    expect(grid.page.peek()).toBe(0);
    expect(PAGE_SIZES).toContain(100);
  });
});
