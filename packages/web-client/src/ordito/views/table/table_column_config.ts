/**
 * Column configuration layer for the ordito table controller: column
 * visibility persistence, column widths (defaults, overrides, persistence)
 * and the startup restore of the stored configuration.
 */

import { signal, type Grid, type GridRow, type Signal } from '@orditojs/core';

import {
  DEFAULT_TABLE_COLUMNS,
  OPTIONAL_TABLE_COLUMNS,
  TABLE_COLUMNS,
  defaultColumnWidth,
  normalizeTableColumnIds,
} from './table_columns';
import {
  fetchTableColumnIds,
  fetchTableColumnSizes,
  saveTableColumnIds,
  saveTableColumnSizes,
  type TableColumnSizes,
} from './table_preferences';

/** The minimum width a column can be set to (px). */
export const MIN_COLUMN_WIDTH = 40;

/** Controller state surface used by the column configuration API. */
export interface ColumnConfigState<TItem = GridRow> {
  /** The current grid; visibility toggles write its signals. */
  readonly grid: Signal<Grid<TItem>>;
  /** Per-column width overrides; restored widths and edits write it. */
  readonly columnWidths: Signal<ReadonlyMap<string, number>>;
}

/** The controller's column visibility and width API. */
export interface ColumnApi {
  /** Toggles one column's visibility and persists the configuration. */
  setColumnVisible(columnId: string, visible: boolean): void;
  /** Width (px) of one column: stored override or the spec default. */
  columnWidth(columnId: string): number;
  /** Sets one column's width (px), clamped to {@link MIN_COLUMN_WIDTH}, and persists it. */
  setColumnWidth(columnId: string, width: number): void;
}

/** Visible column ids of a grid, in display order. */
export function visibleColumnIds<TItem>(grid: Grid<TItem>): string[] {
  return OPTIONAL_TABLE_COLUMNS.filter(
    (column) => grid.columnVisibility[column.id]?.peek() ?? true,
  ).map((column) => column.id);
}

/** Applies a persisted column configuration to a grid's visibility signals. */
export function applyColumnConfig<TItem>(grid: Grid<TItem>, stored: readonly string[]): void {
  const known = normalizeTableColumnIds(stored);
  for (const column of TABLE_COLUMNS) {
    if (column.id === 'actions') {
      grid.columnVisibility.actions?.set(true);
      continue;
    }
    if (column.id === 'id') {
      grid.columnVisibility.id?.set(false);
      continue;
    }
    grid.columnVisibility[column.id]?.set(known.includes(column.id));
  }
}

/** Applies the persisted column configuration once loaded. */
export function applyPersistedColumns<TItem>(state: ColumnConfigState<TItem>): void {
  void fetchTableColumnIds()
    .then((stored) => {
      applyColumnConfig(state.grid.peek(), stored ?? DEFAULT_TABLE_COLUMNS);
    })
    .catch(() => undefined);
  void fetchTableColumnSizes()
    .then((sizes) => {
      if (sizes !== null) state.columnWidths.set(new Map(Object.entries(sizes)));
    })
    .catch(() => undefined);
}

/** Creates an empty width-override signal. */
export function createColumnWidths(): Signal<ReadonlyMap<string, number>> {
  return signal<ReadonlyMap<string, number>>(new Map());
}

/**
 * Builds the controller's column visibility and width API.
 *
 * @param state grid and width-override state
 * @return the setColumnVisible, columnWidth and setColumnWidth methods
 */
export function createColumnApi<TItem>(state: ColumnConfigState<TItem>): ColumnApi {
  return {
    setColumnVisible: (columnId: string, visible: boolean): void => {
      const current = state.grid();
      current.columnVisibility[columnId]?.set(visible);
      void saveTableColumnIds(visibleColumnIds(current)).catch(() => undefined);
    },
    columnWidth: (columnId: string): number =>
      // Tracked read: template bindings recompute when the widths change.
      state.columnWidths().get(columnId) ?? defaultColumnWidth(columnId),
    setColumnWidth: (columnId: string, width: number): void => {
      const clamped = Math.max(MIN_COLUMN_WIDTH, Math.round(width));
      if (state.columnWidths.peek().get(columnId) === clamped) return;
      const next = new Map(state.columnWidths.peek());
      next.set(columnId, clamped);
      state.columnWidths.set(next);
      const sizes: TableColumnSizes = Object.fromEntries(next);
      void saveTableColumnSizes(sizes).catch(() => undefined);
    },
  };
}
