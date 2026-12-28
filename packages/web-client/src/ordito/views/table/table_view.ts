/**
 * Ordito todo table view.
 *
 * virtualKeyed over the controller's windowed rows, a sticky sortable
 * header, and loading/empty/errored status text plus a retry affordance.
 * The scroll container is injectable: tests drive the Viewport signals
 * directly; production wires them with createScrollViewport().attach().
 */

import {
  computed,
  errorBoundary,
  html,
  signal,
  virtualKeyed,
  type TemplateResult,
  type Viewport,
} from '@orditojs/core';

// GridRow mirrors the unexported core type (walterra/ordito#71).
import type { GridRow, TableColumnId, TableColumnSpec } from './table_columns';
import { TABLE_COLUMNS, cellText } from './table_columns';
import type { TodoTableController } from './table_grid';

/** Options for {@link todoTableView}. */
export interface TableViewOptions {
  /** Reactive table surface (grid, status, windowed rows). */
  readonly controller: TodoTableController;
  /** Measurement surface driving the virtualized window. */
  readonly viewport: Viewport;
  /** Items rendered beyond the visible range on each side. */
  readonly overscan?: number;
}

/** A scroll-driven viewport plus its wiring handle. */
export interface ScrollViewport {
  readonly viewport: Viewport;
  /** Binds the signals to a scroll container element. Returns the teardown. */
  attach(element: HTMLElement): () => void;
}

/**
 * Creates a Viewport driven by a real scroll container.
 *
 * @return viewport signals plus an attach() wiring function
 */
export function createScrollViewport(): ScrollViewport {
  const scrollTop = signal(0);
  const height = signal(0);
  return {
    viewport: { scrollTop, height },
    attach: (element: HTMLElement): (() => void) => {
      const update = (): void => {
        scrollTop.set(element.scrollTop);
        height.set(element.clientHeight);
      };
      element.addEventListener('scroll', update);
      update();
      return () => element.removeEventListener('scroll', update);
    },
  };
}

/** Renders the sort-indicator glyph for one column header. */
function sortIndicator(controller: TodoTableController, columnId: TableColumnId): string {
  const sort = controller.grid().sortState();
  if (sort === null || sort.column !== columnId) return '';
  return sort.direction === 'asc' ? '\u25B2' : '\u25BC';
}

/** Builds one sortable header cell. */
function headerCell(controller: TodoTableController, column: TableColumnSpec): TemplateResult {
  const indicator = computed(() => sortIndicator(controller, column.id));
  return html`<button
    type="button"
    class="table-sort"
    data-column="${column.id}"
    onclick=${() => controller.grid().toggleSort(column.id)}
  >
    ${column.label} ${indicator}
  </button>`;
}

/** Builds the sticky header row from the static column specs. */
function tableHeader(controller: TodoTableController): TemplateResult {
  return html`<div class="table-header" role="row">
    ${TABLE_COLUMNS.map((column) => headerCell(controller, column))}
  </div>`;
}

/** Builds one virtualized row from a grid row. */
function renderRow(row: GridRow): TemplateResult {
  const cells = TABLE_COLUMNS.map(
    (column) =>
      html`<span class="${`table-cell cell-${column.id}`}">${cellText(column.id, row)}</span>`,
  );
  return html`<div class="table-row" data-todo-id="${String(row.id)}">${cells}</div>`;
}

/** Derives the status line text from resource status and row count. */
function statusMessage(controller: TodoTableController): string {
  const status = controller.status();
  if (status === 'loading') return 'Loading todos...';
  if (status === 'error') return 'Failed to load todos.';
  return controller.filteredCount() === 0 ? 'No todos found.' : '';
}

/**
 * Renders the todo table view.
 *
 * @param options controller, viewport and overscan
 * @return a mountable template result
 */
export function todoTableView(options: TableViewOptions): TemplateResult {
  const { controller } = options;
  const statusText = computed(() => statusMessage(controller));
  const retryClass = computed(() =>
    controller.status() === 'error' ? 'table-retry' : 'table-retry hidden',
  );
  const rows = virtualKeyed(
    controller.windowed,
    {
      key: (row: GridRow) => String(row.id),
      viewport: options.viewport,
      ...(options.overscan !== undefined ? { overscan: options.overscan } : {}),
    },
    renderRow,
  );
  const body = errorBoundary(
    (error: unknown) => html`<p class="table-error">Failed to render todos: ${String(error)}</p>`,
    () =>
      html`<div class="table-scroll">
        ${tableHeader(controller)}
        <div class="table-rows">${rows}</div>
      </div>`,
  );
  return html`<div class="todo-table">
    <div class="table-status" role="status">${statusText}</div>
    <button type="button" class="${retryClass}" onclick=${() => void controller.refresh()}>
      Retry
    </button>
    ${body}
  </div>`;
}
