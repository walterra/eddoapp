/**
 * Pure column definitions for the ordito todo table.
 *
 * Column ids name fields of the grid's source rows (see todoToRow);
 * sorting and filtering always read these raw values. cellText() renders
 * presentation strings for the view layer.
 */

import type { GridColumnDef } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

/**
 * Mirror of ordito's materialized grid row type (`data/grid.ts`).
 * Local copy until the barrel exports it upstream (walterra/ordito#71).
 */
export type GridRow = Record<string, unknown>;

/** Column ids of the todo grid, in display order. */
export const TABLE_COLUMN_IDS = [
  'id',
  'title',
  'context',
  'tags',
  'due',
  'completed',
  'active',
] as const;

/** A column id of the todo grid. */
export type TableColumnId = (typeof TABLE_COLUMN_IDS)[number];

/** A table column with its display label. */
export interface TableColumnSpec {
  readonly id: TableColumnId;
  readonly label: string;
}

/** Column specs in display order. */
export const TABLE_COLUMNS: readonly TableColumnSpec[] = [
  { id: 'id', label: 'ID' },
  { id: 'title', label: 'Title' },
  { id: 'context', label: 'Context' },
  { id: 'tags', label: 'Tags' },
  { id: 'due', label: 'Due' },
  { id: 'completed', label: 'Completed' },
  { id: 'active', label: 'Active' },
];

/** Narrows a string to a table column id. */
export function isTableColumnId(value: string): value is TableColumnId {
  return (TABLE_COLUMN_IDS as readonly string[]).includes(value);
}

/** Reports whether a todo carries a running time-tracker entry. */
export function hasRunningTracker(todo: Todo): boolean {
  return Object.values(todo.active).some((entry) => entry === null);
}

/** Maps a todo onto its raw grid row (column id -> raw cell value). */
export function todoToRow(todo: Todo): GridRow {
  return {
    id: todo._id,
    title: todo.title,
    context: todo.context,
    tags: todo.tags,
    due: todo.due,
    completed: todo.completed,
    active: hasRunningTracker(todo),
  };
}

/** Ordito grid column defs for the todo table. */
export function gridColumnDefs(): GridColumnDef[] {
  return TABLE_COLUMNS.map((column) => ({ id: column.id }));
}

/** Joins tag names for the tags cell. */
export function formatTags(tags: readonly string[]): string {
  return tags.join(', ');
}

/** Formats a completion timestamp as 'YYYY-MM-DD HH:mm', empty when unset. */
export function formatCompleted(completed: string | null): string {
  return completed === null ? '' : completed.replace('T', ' ').slice(0, 16);
}

/** Renders the display text of one cell. */
export function cellText(columnId: TableColumnId, row: GridRow): string {
  const value = row[columnId];
  switch (columnId) {
    case 'tags':
      return Array.isArray(value) ? formatTags(value as readonly string[]) : '';
    case 'completed':
      return formatCompleted(typeof value === 'string' ? value : null);
    case 'active':
      return value === true ? '\u25CF' : '';
    default:
      return value === null || value === undefined ? '' : String(value);
  }
}
