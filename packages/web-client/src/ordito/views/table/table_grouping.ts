/**
 * Context grouping for the ordito table view.
 *
 * The React table groups rows by context with a group header per section
 * and a per-context duration (components/todo_table_context_group.tsx).
 * This module derives the same render items from the grid's windowed
 * rows: context sections sorted alphabetically, rows in their current
 * grid order within a section.
 *
 * Workaround for the missing group-by primitive in createGrid/
 * virtualKeyed (walterra/ordito#100): group headers are synthesized as
 * pseudo rows of a hand-rolled WindowedSource.
 */

import { getFormattedDuration } from '@eddo/core-shared';

import type { Todo } from '@eddo/core-shared';

import type { GridRow } from './table_columns';

/** The default context label, mirroring the React table. */
export const CONTEXT_DEFAULT = 'private';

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

/** Reads the group key of a row. */
function rowContext(row: GridRow): string {
  const context = row['context'];
  return typeof context === 'string' && context !== '' ? context : CONTEXT_DEFAULT;
}

/** Sums the row durations of one group. */
function sumDurations(rows: readonly GridRow[]): number {
  return rows.reduce((total, row) => total + Number(row['active'] ?? 0), 0);
}

/** Formats a duration in milliseconds, falling back to '0m'. */
export function formatDuration(ms: number): string {
  return getFormattedDuration(ms);
}

/** Builds the items of one group: header first, then its rows in order. */
function groupItems(context: string, rows: readonly GridRow[]): readonly RenderItem[] {
  return [
    {
      kind: 'group',
      context,
      duration: formatDuration(sumDurations(rows)),
      rowCount: rows.length,
    },
    ...rows.map((row) => ({ kind: 'row', row }) as const),
  ];
}

/**
 * Groups rows by context, mirroring the React table's grouping.
 *
 * @param rows the filtered/sorted/windowed rows to group
 * @return render items: group headers with per-context durations,
 *   sections sorted alphabetically, rows in their input order
 */
export function groupRows(rows: readonly GridRow[]): readonly RenderItem[] {
  const byContext = new Map<string, GridRow[]>();
  for (const row of rows) {
    const context = rowContext(row);
    const existing = byContext.get(context);
    if (existing) existing.push(row);
    else byContext.set(context, [row]);
  }
  const contexts = [...byContext.keys()].sort((a, b) => a.localeCompare(b));
  return contexts.flatMap((context) => groupItems(context, byContext.get(context) ?? []));
}
