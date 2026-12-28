/**
 * Pure column definitions for the ordito todo table.
 *
 * Column ids name fields of the grid's source rows (see todoToRow);
 * sorting and filtering always read these raw values. cellText() renders
 * presentation strings for the view layer.
 */

import type { GridColumnDef } from '@orditojs/core';

import { getActiveDuration } from '@eddo/core-shared';

import type { Todo } from '@eddo/core-shared';

/**
 * Mirror of ordito's materialized grid row type (`data/grid.ts`).
 * Local copy until the barrel exports it upstream (walterra/ordito#71).
 */
export type GridRow = Record<string, unknown>;

/** Column ids of the todo grid, in display order. */
export const TABLE_COLUMN_IDS = [
  'status',
  'id',
  'title',
  'context',
  'subtasks',
  'tags',
  'due',
  'completed',
  'repeat',
  'link',
  'description',
  'active',
  'actions',
] as const;

/**
 * The grid's hidden row-id column (createGrid default).
 * Local constant: ordito declares DEFAULT_ROW_ID_COLUMN but the barrel
 * does not export it (walterra/ordito#101).
 */
export const ROW_ID_COLUMN = '$rowId';

/** A column id of the todo grid. */
export type TableColumnId = (typeof TABLE_COLUMN_IDS)[number];

/** A table column with its display label and default width (px). */
export interface TableColumnSpec {
  readonly id: TableColumnId;
  readonly label: string;
  /** Default column width in pixels, mirroring the React column sizes. */
  readonly width: number;
}

/** Column specs in display order. */
export const TABLE_COLUMNS: readonly TableColumnSpec[] = [
  { id: 'status', label: '', width: 52 },
  { id: 'id', label: 'ID', width: 200 },
  { id: 'title', label: 'Title', width: 300 },
  { id: 'context', label: 'Context', width: 128 },
  { id: 'subtasks', label: 'Subtasks', width: 80 },
  { id: 'tags', label: 'Tags', width: 192 },
  { id: 'due', label: 'Due', width: 128 },
  { id: 'completed', label: 'Completed', width: 160 },
  { id: 'repeat', label: 'Repeat', width: 96 },
  { id: 'link', label: 'Link', width: 80 },
  { id: 'description', label: 'Description', width: 320 },
  { id: 'active', label: 'Time', width: 112 },
  { id: 'actions', label: 'Actions', width: 52 },
];

/** Narrows a string to a table column id. */
export function isTableColumnId(value: string): value is TableColumnId {
  return (TABLE_COLUMN_IDS as readonly string[]).includes(value);
}

/** Default width (px) of one column, falling back to 120 for unknown ids. */
export function defaultColumnWidth(columnId: string): number {
  return TABLE_COLUMNS.find((column) => column.id === columnId)?.width ?? 120;
}

/** Reports whether a todo carries a running time-tracker entry. */
export function hasRunningTracker(todo: Todo): boolean {
  return Object.values(todo.active).some((entry) => entry === null);
}

/** Maps a todo onto its raw grid row (column id -> raw cell value). */
export function todoToRow(todo: Todo): GridRow {
  return {
    status: todo.completed !== null,
    id: todo._id,
    title: todo.title,
    context: todo.context,
    subtasks: '',
    tags: todo.tags,
    due: todo.due,
    completed: todo.completed,
    repeat: todo.repeat,
    link: todo.link,
    description: todo.description,
    active: getActiveDuration(todo.active),
    actions: '',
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

/** Formats the repeat interval as 'N days', '-' when the todo does not repeat. */
export function formatRepeat(repeat: number | null): string {
  return repeat === null || repeat === 0 ? '-' : `${repeat} days`;
}

/** Columns whose cells render dedicated widgets, not text. */
const WIDGET_COLUMNS: ReadonlySet<string> = new Set([
  'status',
  'subtasks',
  'link',
  'active',
  'actions',
]);

/** Default text renderer for plain scalar cells. */
function plainText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

/** Per-column text renderers, over the plain default. */
const TEXT_RENDERERS: Partial<Record<TableColumnId, (value: unknown) => string>> = {
  tags: (value) => (Array.isArray(value) ? formatTags(value as readonly string[]) : ''),
  completed: (value) => formatCompleted(typeof value === 'string' ? value : null),
  repeat: (value) => formatRepeat(typeof value === 'number' ? value : null),
  description: (value) =>
    value === null || value === undefined || value === '' ? '-' : String(value),
};

/** Renders the display text of one cell. */
export function cellText(columnId: TableColumnId, row: GridRow): string {
  if (WIDGET_COLUMNS.has(columnId)) return '';
  const renderer = TEXT_RENDERERS[columnId] ?? plainText;
  return renderer(row[columnId]);
}
