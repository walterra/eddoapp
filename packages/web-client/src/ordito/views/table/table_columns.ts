/**
 * Pure column definitions for the ordito todo table.
 *
 * Column ids name fields of the grid's source rows (see todoToRow);
 * sorting and filtering always read these raw values. cellText() renders
 * presentation strings for the view layer.
 */

import { type GridColumnDef, type GridRow } from '@orditojs/core';

import { getActiveDuration } from '@eddo/core-shared';

import type { Todo } from '@eddo/core-shared';

export type { GridRow } from '@orditojs/core';

/** The default context label, mirroring the React table. */
export const CONTEXT_DEFAULT = 'private';

/** Column ids of the todo grid, in display order (React canonical order). */
export const TABLE_COLUMN_IDS = [
  'status',
  'id',
  'title',
  'due',
  'tags',
  'active',
  'subtasks',
  'context',
  'completed',
  'repeat',
  'link',
  'description',
  'actions',
] as const;

/** A column id of the todo grid. */
export type TableColumnId = (typeof TABLE_COLUMN_IDS)[number];

/** A table column with its display label and default width (px). */
export interface TableColumnSpec {
  readonly id: TableColumnId;
  readonly label: string;
  /** Default column width in pixels, mirroring the React column sizes. */
  readonly width: number;
}

/** Column specs in display order (labels mirror the React view settings). */
export const TABLE_COLUMNS: readonly TableColumnSpec[] = [
  { id: 'status', label: '', width: 52 },
  { id: 'id', label: 'ID', width: 200 },
  { id: 'title', label: 'Title', width: 300 },
  { id: 'due', label: 'Due Date', width: 128 },
  { id: 'tags', label: 'Tags', width: 192 },
  { id: 'active', label: 'Time Tracked', width: 112 },
  { id: 'subtasks', label: 'Subtasks', width: 80 },
  { id: 'context', label: 'Context', width: 128 },
  { id: 'completed', label: 'Completed Date', width: 160 },
  { id: 'repeat', label: 'Repeat', width: 96 },
  { id: 'link', label: 'Link', width: 80 },
  { id: 'description', label: 'Description', width: 320 },
  { id: 'actions', label: 'Actions', width: 52 },
];

/** Columns exposed by the React-compatible column picker. */
export const OPTIONAL_TABLE_COLUMNS: readonly TableColumnSpec[] = TABLE_COLUMNS.filter(
  (column) => column.id !== 'id' && column.id !== 'actions',
);

/** Fallback optional columns when no stored preference exists. */
export const DEFAULT_OPTIONAL_TABLE_COLUMNS: readonly TableColumnId[] = OPTIONAL_TABLE_COLUMNS.map(
  (column) => column.id,
);

/** Default grid columns; row actions are always present. */
export const DEFAULT_TABLE_COLUMNS: readonly TableColumnId[] = [
  ...DEFAULT_OPTIONAL_TABLE_COLUMNS,
  'actions',
];

/** Converts an ordito column id to its persisted React preference id. */
export function toPreferenceTableColumnId(id: string): string {
  return id === 'active' ? 'timeTracked' : id;
}

/**
 * Translates stored React column ids to ordito ids and drops internal columns.
 *
 * @param columns stored preference ids
 * @return unique ordito ids for optional columns
 */
export function normalizeTableColumnIds(columns: readonly string[]): TableColumnId[] {
  const translated = columns.map((id) => (id === 'timeTracked' ? 'active' : id));
  return [
    ...new Set(
      translated.filter(
        (id): id is TableColumnId => isTableColumnId(id) && id !== 'id' && id !== 'actions',
      ),
    ),
  ];
}

/**
 * Serializes ordito ids back to the React preference format.
 *
 * @param columns visible ordito column ids
 * @return preference ids without internal grid columns
 */
export function serializeTableColumnIds(columns: readonly string[]): string[] {
  return [
    ...new Set(
      columns.filter((id) => id !== 'id' && id !== 'actions').map(toPreferenceTableColumnId),
    ),
  ];
}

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
    context: todo.context || CONTEXT_DEFAULT,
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
