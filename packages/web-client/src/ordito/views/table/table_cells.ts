/**
 * Per-column cell rendering for the ordito table view.
 *
 * Interactive columns (status, title, subtasks, tags, due, active,
 * actions) render widgets; plain columns render their cell text. Every
 * widget cell hides itself with the column's visibility signal so
 * headers and rows stay aligned when a column is toggled off.
 */

import { computed, html, type TemplateResult } from '@orditojs/core';

import { getActiveDuration } from '@eddo/core-shared';

import type { Todo } from '@eddo/core-shared';

import { editableDueCell, editableTitleCell } from './editable_cells';
import type { PopoverManager } from './popovers';
import { subtasksCell, tagsCell } from './popovers';
import { completionToggleButton, copyIdButton, rowActionsMenu } from './row_actions';
import type { GridRow, TableColumnId, TableColumnSpec } from './table_columns';
import { ROW_ID_COLUMN, cellText } from './table_columns';
import type { TodoTableController } from './table_grid';
import { formatDuration } from './table_grouping';

/** Per-row context shared by every widget cell. */
export interface RowRenderingContext {
  /** The view's popover manager. */
  readonly manager: PopoverManager;
  /** Host edit callback; the action-menu item is hidden when absent. */
  readonly onEdit?: (todo: Todo) => void;
  /** Display timezone for scheduled times; defaults to the system zone. */
  readonly timeZone?: string;
  /** Host dependency-graph drilldown; the menu item is hidden when absent. */
  readonly onShowDependencies?: (todo: Todo) => void;
  /** The todo behind the row; child rows carry it, top-level rows resolve it. */
  readonly todo?: Todo;
}

/** A widget factory rendering one interactive column's cell. */
type WidgetFactory = (
  controller: TodoTableController,
  columnId: TableColumnId,
  row: GridRow,
  context: RowRenderingContext,
) => TemplateResult;

/** Reads a row's todo: child rows carry it, top-level rows resolve it. */
function todoFor(
  controller: TodoTableController,
  row: GridRow,
  context: RowRenderingContext,
): Todo | undefined {
  return context.todo ?? controller.todoAt(Number(row[ROW_ID_COLUMN]));
}

/** Plain text cell for non-interactive columns (and stale widgets). */
function textCell(columnId: TableColumnId, row: GridRow): TemplateResult {
  return html`<span class=${`table-cell cell-${columnId}`}>${cellText(columnId, row)}</span>`;
}

/** Status cell: completion toggle plus copy-ID button. */
function statusCell(
  controller: TodoTableController,
  row: GridRow,
  context: RowRenderingContext,
): TemplateResult {
  const todo = todoFor(controller, row, context);
  if (todo === undefined) return html`<span class="cell-status table-cell"></span>`;
  return html`<span class="cell-status table-cell">
    ${completionToggleButton(todo)}${copyIdButton(todo._id)}
  </span>`;
}

/** Live-ticking duration cell for a row's todo. */
function activeDurationCell(
  controller: TodoTableController,
  row: GridRow,
  context: RowRenderingContext,
): TemplateResult {
  const text = computed(() => {
    void controller.tick();
    const todo = todoFor(controller, row, context);
    const ms = todo !== undefined ? getActiveDuration(todo.active) : Number(row['active'] ?? 0);
    return ms > 0 ? formatDuration(ms) : '0m';
  });
  const runningClass = computed(() => {
    void controller.tick();
    const todo = todoFor(controller, row, context);
    const running =
      todo !== undefined && Object.values(todo.active).some((entry) => entry === null);
    return running ? 'table-cell cell-active table-active--running' : 'table-cell cell-active';
  });
  return html`<span class=${runningClass}>${text}</span>`;
}

/** Runs a todo-bound widget, falling back to text while the row is stale. */
function withTodo(
  controller: TodoTableController,
  columnId: TableColumnId,
  row: GridRow,
  context: RowRenderingContext,
  widget: (todo: Todo) => TemplateResult,
): TemplateResult {
  const todo = todoFor(controller, row, context);
  return todo === undefined ? textCell(columnId, row) : widget(todo);
}

/**
 * Expand/collapse toggle for a row with subtasks (React ExpandToggle).
 *
 * Renders a hidden button plus a spacer while the row has no children,
 * so titles stay aligned whether or not a row is expandable.
 *
 * @param controller the table controller
 * @param todo the row's todo
 * @return a template with the toggle button and its spacer
 */
function expandToggle(controller: TodoTableController, todo: Todo): TemplateResult {
  const knownCount = computed(() => controller.subtaskCounts().get(todo._id)?.total ?? 0);
  const loadedCount = computed(() => controller.expansion.childrenByParent().get(todo._id)?.length ?? 0);
  const hasChildren = computed(() => knownCount() > 0 || loadedCount() > 0);
  const expanded = computed(() => controller.expansion.expanded().has(todo._id));
  const buttonClass = computed(() =>
    hasChildren() ? 'table-expand' : 'table-expand table-cell-hidden',
  );
  const spacerClass = computed(() =>
    hasChildren() ? 'table-expand-spacer table-cell-hidden' : 'table-expand-spacer',
  );
  const glyph = computed(() => (expanded() ? '\u25BE' : '\u25B8'));
  const title = computed(() =>
    expanded() ? 'Collapse subtasks' : 'Expand subtasks',
  );
  const ariaExpanded = computed(() => String(expanded()));
  return html`<button
      type="button"
      class=${buttonClass}
      title=${title}
      aria-expanded=${ariaExpanded}
      onclick=${() => controller.expansion.toggle(todo._id)}
    >
      ${glyph}
    </button>
    <span class=${spacerClass}></span>`;
}

/** Link cell: external anchor mirroring the React Link column. */
function linkCell(
  controller: TodoTableController,
  row: GridRow,
  context: RowRenderingContext,
): TemplateResult {
  const todo = todoFor(controller, row, context);
  const link = todo?.link ?? (typeof row['link'] === 'string' ? row['link'] : null);
  if (link === null || link === undefined || link === '') {
    return html`<span class="table-cell cell-link">-</span>`;
  }
  return html`<a class="table-cell cell-link" href=${link} rel="noreferrer" target="_blank">
    Link
  </a>`;
}

/** Widget lookup for the interactive columns. */
const WIDGETS: Partial<Record<TableColumnId, WidgetFactory>> = {
  status: (controller, _columnId, row, context) => statusCell(controller, row, context),
  active: (controller, _columnId, row, context) => activeDurationCell(controller, row, context),
  link: (controller, _columnId, row, context) => linkCell(controller, row, context),
  title: (controller, columnId, row, context) =>
    withTodo(controller, columnId, row, context, (todo) =>
      html`<span class="cell-title-wrap">
        ${expandToggle(controller, todo)}
        ${editableTitleCell(
          todo,
          context.timeZone !== undefined ? { timeZone: context.timeZone } : {},
        )}
      </span>`,
    ),
  subtasks: (controller, columnId, row, context) =>
    withTodo(controller, columnId, row, context, (todo) => subtasksCell(controller, todo, context.manager)),
  tags: (controller, columnId, row, context) =>
    withTodo(controller, columnId, row, context, (todo) => tagsCell(todo, context.manager)),
  due: (controller, columnId, row, context) =>
    withTodo(controller, columnId, row, context, editableDueCell),
  actions: (controller, columnId, row, context) =>
    withTodo(controller, columnId, row, context, (todo) =>
      rowActionsMenu({
        todo,
        ...(context.onEdit ? { onEdit: context.onEdit } : {}),
        ...(context.onShowDependencies
          ? { onShowDependencies: context.onShowDependencies }
          : {}),
      }),
    ),
};

/** Wraps a cell in the column's visibility toggle and width style. */
function visibleCell(
  controller: TodoTableController,
  column: TableColumnSpec,
  cell: TemplateResult,
): TemplateResult {
  const wrapClass = computed(() => {
    const visibility = controller.grid().columnVisibility[column.id];
    const shown = visibility === undefined || visibility();
    return shown ? 'table-cell-wrap' : 'table-cell-wrap table-cell-hidden';
  });
  const wrapStyle = computed(() => `width: ${controller.columnWidth(column.id)}px`);
  return html`<span class=${wrapClass} style=${wrapStyle}>${cell}</span>`;
}

/** Renders one table cell of one row. */
export function renderCell(
  controller: TodoTableController,
  column: TableColumnSpec,
  row: GridRow,
  context: RowRenderingContext,
): TemplateResult {
  const factory = WIDGETS[column.id];
  const cell = factory?.(controller, column.id, row, context) ?? textCell(column.id, row);
  return visibleCell(controller, column, cell);
}
