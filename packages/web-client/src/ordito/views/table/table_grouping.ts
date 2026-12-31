/**
 * Context grouping for the ordito table view.
 *
 * The React table groups rows by context with a group header per section
 * and a per-context duration (todo_table_context_group.tsx). The grid's
 * native `groupBy` (createGrid, walterra/ordito#100) emits the group
 * headers; this module supplies the header aggregate (per-context
 * duration and row count), maps native group items onto the render item
 * shape, and orders the source rows so group headers appear in
 * alphabetical context order like the React table.
 */

import { getFormattedDuration } from '@eddo/core-shared';

import type { GridGroupItem, GridRow } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { CONTEXT_DEFAULT } from './table_columns';

export { CONTEXT_DEFAULT };

/** A renderable table item: one todo row or one group header. */
export type RenderItem = TableRowItem | GroupHeaderItem | ChildRowItem;

/** A single todo row item. */
export interface TableRowItem {
  readonly kind: 'row';
  readonly row: GridRow;
}

/** A context group header item. */
export interface GroupHeaderItem {
  readonly kind: 'group';
  readonly context: string;
  readonly duration: string;
  readonly rowCount: number;
}

/** An expanded subtask row item (see table_expansion.ts). */
export interface ChildRowItem {
  readonly kind: 'child';
  readonly todo: Todo;
  /** Nesting depth below its parent row; 1 for direct children. */
  readonly depth: number;
}

/** The group header label carried by native group items. */
export interface GroupLabel {
  readonly context: string;
  readonly duration: string;
  readonly rowCount: number;
}

/** Formats a duration in milliseconds. */
export function formatDuration(ms: number): string {
  return getFormattedDuration(ms);
}

/** Sums the row durations of one group. */
function sumDurations(rows: readonly GridRow[]): number {
  return rows.reduce((total, row) => total + Number(row['active'] ?? 0), 0);
}

/**
 * The `groupBy` aggregate: the group header label from the group's rows.
 *
 * @param rows the group's member rows (grid order)
 * @return the header label: context, summed duration, row count
 */
export function contextGroupLabel(rows: readonly GridRow[]): GroupLabel {
  const raw = rows[0]?.['context'];
  const context = typeof raw === 'string' && raw !== '' ? raw : CONTEXT_DEFAULT;
  return {
    context,
    duration: formatDuration(sumDurations(rows)),
    rowCount: rows.length,
  };
}

/**
 * Maps a native group item onto the render item shape, reading its label
 * from the {@link contextGroupLabel} aggregate.
 *
 * @param item the native grid group item
 * @return the group header render item
 */
export function toGroupHeader(item: GridGroupItem): GroupHeaderItem {
  const label = item.label as GroupLabel;
  return {
    kind: 'group',
    context: label.context,
    duration: label.duration,
    rowCount: label.rowCount,
  };
}

/**
 * Orders todos so their context groups appear alphabetically: native
 * group order follows first appearance in the (sorted) set, so sorting
 * the source by context decides the header order. The sort is stable —
 * rows keep their input order within a group.
 *
 * @param todos the todos in data order
 * @return the todos ordered by context (empty contexts count as 'private')
 */
export function sortTodosByContext(todos: readonly Todo[]): readonly Todo[] {
  return [...todos].sort((a, b) =>
    (a.context || CONTEXT_DEFAULT).localeCompare(b.context || CONTEXT_DEFAULT),
  );
}
