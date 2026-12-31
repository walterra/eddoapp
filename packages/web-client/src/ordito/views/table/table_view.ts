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
 * createScrollViewport().attach() onto the rendered scroll element via a
 * ref binding (#98).
 */

import {
  computed,
  DEFAULT_ROW_ID_COLUMN,
  errorBoundary,
  html,
  mount,
  signal,
  virtualKeyed,
  type TemplateRef,
  type TemplateResult,
  type Viewport,
} from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { startChangesBridge, type ChangesBridge } from '../../changes_bridge';
import { ensureObStyles } from '../ob_styles';
import { bulkToolbar, selectionCell } from './selection_bar';
import { renderCell, type RowRenderingContext } from './table_cells';
import type { GridRow } from './table_columns';
import { TABLE_COLUMNS, todoToRow } from './table_columns';
import type { TodoTableController } from './table_grid';
import type { ChildRowItem, GroupHeaderItem, RenderItem } from './table_grouping';
import { tablePagination } from './table_pagination';
import { columnSettingsButton } from './table_settings';
import { ensureTableStyles } from './table_styles';

/** No-op ref binding for views without a scroll-wiring callback. */
const noopRef: TemplateRef<HTMLElement> = () => undefined;

/** Options for {@link todoTableView}. */
export interface TableViewOptions {
  /** Reactive table surface (grid, status, windowed rows). */
  readonly controller: TodoTableController;
  /** Measurement surface driving the virtualized window. */
  readonly viewport: Viewport;
  /** Items rendered beyond the visible range on each side. */
  readonly overscan?: number;
  /**
   * Ref binding applied to the scroll container: called with the element
   * when the template instantiates and with its cleanup (or null) when the
   * template disposes. mountTodoTable wires the scroll viewport through it.
   */
  readonly scrollRef?: TemplateRef<HTMLElement>;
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
 * The initial measurement re-runs on a microtask: a ref binding fires at
 * template instantiation, which can precede mounting the element into the
 * document (where clientHeight becomes real).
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
      queueMicrotask(update);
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
function columnStyle(controller: TodoTableController, columnId: string): { (): string } {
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
  return html`<span
    class=${cellClass}
    style=${columnStyle(controller, columnId)}
    role="columnheader"
  >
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
function tableHeader(controller: TodoTableController): TemplateResult {
  const allSelected = computed(() => {
    const grid = controller.grid();
    return controller.filteredCount() > 0 && grid.selected().size === controller.filteredCount();
  });
  const allChecked = computed(() => String(allSelected()));
  return html`<div class="table-header" role="row">
    <span class="table-selection-cell" role="cell">
      <button
        type="button"
        role="checkbox"
        class="table-select-all"
        aria-checked=${allChecked}
        title="Select all"
        onclick=${() => (allSelected() ? controller.grid().clearSelection() : controller.grid().selectAll())}
      ></button>
    </span>
    ${TABLE_COLUMNS.map((column) => headerCell(controller, column.id, column.label))}
    <span class="table-settings-cell" role="cell">${columnSettingsButton(controller)}</span>
  </div>`;
}

/** Builds the context group header row. */
function renderGroupHeader(item: GroupHeaderItem): TemplateResult {
  return html`<div
    class="table-group"
    role="row"
    data-testid="todo-table-group"
    data-context="${item.context}"
  >
    <span class="table-group-cell" role="cell">
      <h3 class="table-group-context">${item.context}</h3>
      <span class="table-group-duration">${item.duration}</span>
      <span class="table-group-count">${item.rowCount}</span>
    </span>
  </div>`;
}

/**
 * Resolves the todo id behind one projected grid row.
 *
 * Grid rows are projected: a hidden column's field is absent, so the id
 * column cannot be read from the row. The source todo resolves by the
 * always-present `$rowId` index, with the row id keeping uniqueness as
 * fallback while the controller data is stale.
 *
 * @param controller the table controller
 * @param row the projected grid row
 * @return the todo id, or a `row:<rowId>` fallback key
 */
function rowTodoId(controller: TodoTableController, row: GridRow): string {
  const rowId = Number(row[DEFAULT_ROW_ID_COLUMN]);
  return controller.todoAt(rowId)?._id ?? `row:${rowId}`;
}

/** Builds one virtualized todo row from a grid row. */
function renderRow(
  controller: TodoTableController,
  row: GridRow,
  context: RowRenderingContext,
): TemplateResult {
  const cells = TABLE_COLUMNS.map((column) => renderCell(controller, column, row, context));
  return html`<div
    class="table-row"
    role="row"
    data-testid="todo-table-row"
    data-todo-id="${rowTodoId(controller, row)}"
  >
    <span class="table-selection-cell" role="cell">${selectionCell(controller, row)}</span>
    ${cells}
  </div>`;
}

/** Builds one expanded subtask row with an empty selection cell for alignment. */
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
    class="table-row--child table-row"
    role="row"
    data-testid="todo-table-row"
    data-todo-id="${item.todo._id}"
    data-depth="${item.depth}"
  >
    <span class="table-selection-cell table-selection-cell--empty" role="cell"></span>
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

/**
 * Fingerprint of one todo's displayed data.
 *
 * virtualKeyed keeps a surviving entry as-is while its key and index are
 * unchanged, so a row whose todo mutates without moving (a completion
 * toggle, an inline edit) would render stale content. Folding the revision
 * and the editable fields into the key forces a fresh render on change.
 *
 * @param todo the todo behind one row
 * @return the fingerprint string
 */
function todoFingerprint(todo: Todo): string {
  return [todo._rev ?? '', todo.completed ?? '', todo.title, todo.due, todo.tags.join(',')].join(
    '|',
  );
}

/**
 * Key of one grouped render item for virtualKeyed.
 *
 * Row keys resolve through the controller (projected rows may lack the id
 * column) and carry the todo fingerprint, so keys stay unique and stable
 * under column visibility changes while data mutations re-render rows.
 *
 * @param controller the table controller
 * @param item the grouped render item
 * @return the stable item key
 */
function itemKey(controller: TodoTableController, item: RenderItem): string {
  if (item.kind === 'group') return `group:${item.context}:${item.rowCount}:${item.duration}`;
  if (item.kind === 'child') return `child:${item.todo._id}:${todoFingerprint(item.todo)}`;
  const todo = controller.todoAt(Number(item.row[DEFAULT_ROW_ID_COLUMN]));
  const id = todo?._id ?? rowTodoId(controller, item.row);
  return `row:${id}:${todo === undefined ? '' : todoFingerprint(todo)}`;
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
 * @param options controller, viewport, overscan, scroll ref, onEdit
 * @return a mountable template result
 */
export function todoTableView(options: TableViewOptions): TemplateResult {
  const { controller } = options;
  const rowContext: RowRenderingContext = {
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
      key: (item: RenderItem) => itemKey(controller, item),
      viewport: options.viewport,
      ...(options.overscan !== undefined ? { overscan: options.overscan } : {}),
    },
    (item: RenderItem) => renderItem(controller, item, rowContext),
  );
  const body = errorBoundary(
    (error: unknown) => html`<p class="table-error">Failed to render todos: ${String(error)}</p>`,
    () =>
      html`<div
        class="table-scroll"
        role="table"
        aria-label="Todos"
        style="max-height: calc(100vh - 230px);"
        ref=${options.scrollRef ?? noopRef}
      >
        ${tableHeader(controller)}
        <div class="table-rows" role="rowgroup">${items}</div>
      </div>`,
  );
  return html`<div class="todo-table" data-testid="todo-table">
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
  /** When false, skips the changes-bridge subscription (tests). */
  readonly live?: boolean;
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
 * Mounts the table into a real container, wires the scroll viewport onto
 * the rendered scroll element through a ref binding (#98) and subscribes
 * the shared changes bridge so server edits revalidate the range resource
 * the same way the board view does (the shell owns no bridge itself).
 *
 * @param el container element to mount into
 * @param options controller and optional view options
 * @return teardown disposing template, popovers, bridge and scroll wiring
 */
export function mountTodoTable(el: Element, options: MountTodoTableOptions): () => void {
  ensureObStyles();
  ensureTableStyles();
  const bridge: ChangesBridge | undefined =
    options.live === false ? undefined : startChangesBridge();
  const scroll = createScrollViewport();
  const attachScroll: TemplateRef<HTMLElement> = (element) =>
    element === null ? undefined : scroll.attach(element);
  const result = todoTableView({
    controller: options.controller,
    viewport: scroll.viewport,
    scrollRef: attachScroll,
    ...(options.overscan !== undefined ? { overscan: options.overscan } : {}),
    ...(options.onEdit ? { onEdit: options.onEdit } : {}),
    ...(options.timeZone !== undefined ? { timeZone: options.timeZone } : {}),
    ...(options.onShowDependencies ? { onShowDependencies: options.onShowDependencies } : {}),
  });
  // Template disposal cascades: the scroll ref cleanup detaches the wiring.
  const disposeTemplate = mount(result, el);
  return () => {
    bridge?.close();
    disposeTemplate();
  };
}
