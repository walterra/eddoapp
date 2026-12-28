/**
 * Pagination controls for the ordito table view.
 *
 * Binds the grid's page/pageSize/pageCount signals: prev/next stepping,
 * a "Page X of Y" label and a page-size select. Hidden while the
 * filtered set fits one page.
 */

import { computed, html, type TemplateResult } from '@orditojs/core';

import type { TodoTableController } from './table_grid';

/** Page sizes offered by the select. */
export const PAGE_SIZES: readonly number[] = [25, 50, 100, 200];

/**
 * Builds the pagination bar for a table controller.
 *
 * @param controller the table controller owning the grid
 * @return a pagination template
 */
export function tablePagination(controller: TodoTableController): TemplateResult {
  const pageCount = computed(() => Math.max(1, controller.grid().pageCount()));
  const page = computed(() => Math.min(Math.max(0, controller.grid().page()), pageCount() - 1));
  const pageSize = computed(() => Math.max(1, controller.grid().pageSize()));
  const label = computed(() => `Page ${page() + 1} of ${pageCount()}`);
  const barClass = computed(() =>
    pageCount() > 1 ? 'table-pagination' : 'table-pagination table-pagination-hidden',
  );

  const goTo = (target: number): void => {
    controller.grid().page.set(Math.min(Math.max(0, target), pageCount() - 1));
  };
  const changeSize = (event: Event): void => {
    const value = Number((event.target as HTMLSelectElement).value);
    if (!Number.isFinite(value) || value <= 0) return;
    controller.grid().pageSize.set(Math.floor(value));
    controller.grid().page.set(0);
  };

  const options = PAGE_SIZES.map(
    (size) => html`<option value=${size} selected=${size === pageSize()}>${size}</option>`,
  );

  return html`<div class=${barClass} role="group" aria-label="Pagination">
    <button type="button" class="table-page-prev" onclick=${() => goTo(page() - 1)}>Prev</button>
    <span class="table-page-label">${label}</span>
    <button type="button" class="table-page-next" onclick=${() => goTo(page() + 1)}>Next</button>
    <label class="table-page-size-label">
      Rows
      <select class="table-page-size" onchange=${changeSize}>
        ${options}
      </select>
    </label>
  </div>`;
}
