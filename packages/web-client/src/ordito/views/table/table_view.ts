/**
 * Ordito todo table view.
 *
 * virtualKeyed over the controller's context-grouped render items, a
 * sticky sortable header with a select-all toggle and column settings,
 * per-row selection checkboxes, a bulk toolbar, pagination controls, and
 * loading/empty/errored status text plus a retry affordance.
 *
 * The scroll container is injectable: tests drive the Viewport signals
 * directly; production mounts through mountTodoTable(), which wires
 * createScrollViewport().attach() onto the rendered scroll element.
 */

import {
  computed,
  errorBoundary,
  html,
  mount,
  signal,
  virtualKeyed,
  type TemplateResult,
  type Viewport,
} from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { createPopoverManager, type PopoverManager } from './popovers';
import { bulkToolbar, selectionCell } from './selection_bar';
import { renderCell, type RowRenderingContext } from './table_cells';
import type { GridRow } from './table_columns';
import { TABLE_COLUMNS, todoToRow } from './table_columns';
import type { TodoTableController } from './table_grid';
import type { ChildRowItem, GroupHeaderItem, RenderItem } from './table_grouping';
import { tablePagination } from './table_pagination';
import { columnSettingsButton } from './table_settings';

/** Options for {@link todoTableView}. */
export interface TableViewOptions {
  /** Reactive table surface (grid, status, windowed rows). */
  readonly controller: TodoTableController;
  /** Measurement surface driving the virtualized window. */
  readonly viewport: Viewport;
  /** Items rendered beyond the visible range on each side. */
  readonly overscan?: number;
  /** Popover manager for row popovers; created per render when absent. */
  readonly popoverManager?: PopoverManager;
  /** Host edit callback; the action-menu item is hidden when absent. */
  readonly onEdit?: (todo: Todo) => void;
  /** Display timezone for scheduled times; defaults to the system zone. */
  readonly timeZone?: string;
  /** Host dependency-graph drilldown; the menu item is hidden when absent. */
  readonly onShowDependencies?: (todo: Todo) => void;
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
function sortIndicator(controller: TodoTableController, columnId: string): string {
  const sort = controller.grid().sortState();
  if (sort === null || sort.column !== columnId) return '';
  return sort.direction === 'asc' ? '\u25B2' : '\u25BC';
}

/** Width style binding for one column, reactively reading the controller. */
function columnStyle(
  controller: TodoTableController,
  columnId: string,
): { (): string } {
  return computed(() => `width: ${controller.columnWidth(columnId)}px`);
}

/** Builds one sortable header cell. */
function headerCell(
  controller: TodoTableController,
  columnId: string,
  label: string,
): TemplateResult {
  const indicator = computed(() => sortIndicator(controller, columnId));
  const cellClass = computed(() => {
    const visibility = controller.grid().columnVisibility[columnId];
    const shown = visibility === undefined || visibility();
    return shown ? 'table-header-cell' : 'table-header-cell table-cell-hidden';
  });
  return html`<span class=${cellClass} style=${columnStyle(controller, columnId)}>
    <button
      type="button"
      class="table-sort"
      data-column="${columnId}"
      onclick=${() => controller.grid().toggleSort(columnId)}
    >
      ${label} ${indicator}
    </button>
  </span>`;
}

/** Builds the sticky header row: select-all toggle, columns, settings. */
function tableHeader(controller: TodoTableController, manager: PopoverManager): TemplateResult {
  const allSelected = computed(() => {
    const grid = controller.grid();
    return controller.filteredCount() > 0 && grid.selected().size === controller.filteredCount();
  });
  const allChecked = computed(() => String(allSelected()));
  return html`<div class="table-header" role="row">
    <button
      type="button"
      role="checkbox"
      class="table-select-all"
      aria-checked=${allChecked}
      title="Select all"
      onclick=${() => (allSelected() ? controller.grid().clearSelection() : controller.grid().selectAll())}
    >
      ${allSelected}
    </button>
    ${TABLE_COLUMNS.map((column) => headerCell(controller, column.id, column.label))}
    ${columnSettingsButton(controller, manager)}
  </div>`;
}

/** Builds the context group header row. */
function renderGroupHeader(item: GroupHeaderItem): TemplateResult {
  return html`<div class="table-group" role="row" data-context="${item.context}">
    <h3 class="table-group-context">${item.context}</h3>
    <span class="table-group-duration">${item.duration}</span>
    <span class="table-group-count">${item.rowCount}</span>
  </div>`;
}

/** Builds one virtualized todo row from a grid row. */
function renderRow(
  controller: TodoTableController,
  row: GridRow,
  context: RowRenderingContext,
): TemplateResult {
  const cells = TABLE_COLUMNS.map((column) => renderCell(controller, column, row, context));
  return html`<div class="table-row" role="row" data-todo-id="${String(row['id'])}">
    ${selectionCell(controller, row)}${cells}
  </div>`;
}

/** Builds one expanded subtask row (no selection cell, mirroring React). */
function renderChildRow(
  controller: TodoTableController,
  item: ChildRowItem,
  context: RowRenderingContext,
): TemplateResult {
  const row = todoToRow(item.todo);
  const cells = TABLE_COLUMNS.map((column) =>
    renderCell(controller, column, row, { ...context, todo: item.todo }),
  );
  return html`<div
    class="table-row table-row--child"
    role="row"
    data-todo-id="${item.todo._id}"
    data-depth="${item.depth}"
  >
    ${cells}
  </div>`;
}

/** Builds one grouped render item (group header, todo row, or child row). */
function renderItem(
  controller: TodoTableController,
  item: RenderItem,
  context: RowRenderingContext,
): TemplateResult {
  if (item.kind === 'group') return renderGroupHeader(item);
  return item.kind === 'row'
    ? renderRow(controller, item.row, context)
    : renderChildRow(controller, item, context);
}

/** Key of one grouped render item for virtualKeyed. */
function itemKey(item: RenderItem): string {
  if (item.kind === 'group') return `group:${item.context}`;
  if (item.kind === 'child') return `child:${item.todo._id}`;
  return String(item.row['id']);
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
 * @param options controller, viewport, overscan, popover manager, onEdit
 * @return a mountable template result
 */
export function todoTableView(options: TableViewOptions): TemplateResult {
  const { controller } = options;
  const manager = options.popoverManager ?? createPopoverManager();
  const rowContext: RowRenderingContext = {
    manager,
    ...(options.onEdit ? { onEdit: options.onEdit } : {}),
    ...(options.timeZone !== undefined ? { timeZone: options.timeZone } : {}),
    ...(options.onShowDependencies ? { onShowDependencies: options.onShowDependencies } : {}),
  };
  const statusText = computed(() => statusMessage(controller));
  const retryClass = computed(() =>
    controller.status() === 'error' ? 'table-retry' : 'table-retry hidden',
  );
  const items = virtualKeyed(
    controller.grouped,
    {
      key: itemKey,
      viewport: options.viewport,
      ...(options.overscan !== undefined ? { overscan: options.overscan } : {}),
    },
    (item: RenderItem) => renderItem(controller, item, rowContext),
  );
  const body = errorBoundary(
    (error: unknown) => html`<p class="table-error">Failed to render todos: ${String(error)}</p>`,
    () =>
      html`<div class="table-scroll">
        ${tableHeader(controller, manager)}
        <div class="table-rows">${items}</div>
      </div>`,
  );
  return html`<div class="todo-table">
    <div class="table-status" role="status">${statusText}</div>
    <button type="button" class="${retryClass}" onclick=${() => void controller.refresh()}>
      Retry
    </button>
    ${bulkToolbar(controller)} ${body} ${tablePagination(controller)}
  </div>`;
}

/** Options for {@link mountTodoTable}. */
export interface MountTodoTableOptions {
  /** Reactive table surface (grid, status, windowed rows). */
  readonly controller: TodoTableController;
  /** Items rendered beyond the visible range on each side. */
  readonly overscan?: number;
  /** Host edit callback; the action-menu item is hidden when absent. */
  readonly onEdit?: (todo: Todo) => void;
  /** Display timezone for scheduled times; defaults to the system zone. */
  readonly timeZone?: string;
  /** Host dependency-graph drilldown; the menu item is hidden when absent. */
  readonly onShowDependencies?: (todo: Todo) => void;
}

/**
 * Mounts the table into a real container and auto-wires the scroll
 * viewport onto the rendered scroll element.
 *
 * Ordito templates expose no post-render element hook
 * (walterra/ordito#98), so the scroll element is located in the DOM
 * after mounting and wired there.
 *
 * @param el container element to mount into
 * @param options controller and optional view options
 * @return teardown disposing template, popovers and scroll wiring
 */
export function mountTodoTable(el: Element, options: MountTodoTableOptions): () => void {
  const manager = createPopoverManager();
  const scroll = createScrollViewport();
  const result = todoTableView({
    controller: options.controller,
    viewport: scroll.viewport,
    popoverManager: manager,
    ...(options.overscan !== undefined ? { overscan: options.overscan } : {}),
    ...(options.onEdit ? { onEdit: options.onEdit } : {}),
    ...(options.timeZone !== undefined ? { timeZone: options.timeZone } : {}),
    ...(options.onShowDependencies
      ? { onShowDependencies: options.onShowDependencies }
      : {}),
  });
  const disposeTemplate = mount(result, el);
  const scrollEl = el.querySelector('.table-scroll');
  const detach = scrollEl instanceof HTMLElement ? scroll.attach(scrollEl) : undefined;
  return () => {
    detach?.();
    manager.dispose();
    disposeTemplate();
  };
}
