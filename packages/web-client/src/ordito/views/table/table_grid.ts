/**
 * Ordito grid layer for the todo table.
 *
 * createGrid (sort, filters, selection, pagination, visibility) over a
 * columnar table built from todosInRange() rows. The controller owns the
 * resource and rebuilds the grid when data arrives, carrying view state
 * (sort, page, filters, visibility) across the rebuild.
 */

import {
  computed,
  createGrid,
  effect,
  signal,
  table,
  type Computed,
  type Effect,
  type Grid,
  type ResourceState,
  type Signal,
  type Table,
  type WindowedSource,
} from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { todosInRange } from '../../todo_resources';
// GridRow mirrors the unexported core type (walterra/ordito#71).
import type { GridRow } from './table_columns';
import { TABLE_COLUMN_IDS, gridColumnDefs, todoToRow } from './table_columns';

/** Lifecycle status of the table's todo resource, from the view's angle. */
export type TodoTableStatus = 'loading' | 'ready' | 'error';

/** Builds the columnar source table for the todo grid. */
export function todosToTable(todos: readonly Todo[]): Table {
  const rows = todos.map(todoToRow);
  const columns: Record<string, readonly unknown[]> = {};
  for (const id of TABLE_COLUMN_IDS) {
    columns[id] = rows.map((row) => row[id]);
  }
  return table(columns, todos.length);
}

/** Creates a todo grid over the given todos. */
export function createTodoGrid(todos: readonly Todo[]): Grid {
  return createGrid(todosToTable(todos), gridColumnDefs());
}

/**
 * Carries sort, pagination, filter and visibility state onto a rebuilt grid.
 * Selection is dropped: grid row ids are source row indices, which the
 * rebuild invalidates.
 */
export function transferViewState(previous: Grid, next: Grid): Grid {
  next.sortState.set(previous.sortState.peek());
  next.page.set(previous.page.peek());
  next.pageSize.set(previous.pageSize.peek());
  for (const column of next.columns) {
    const filter = previous.filters[column.id];
    if (filter !== undefined) next.filters[column.id]?.set(filter.peek());
    const visibility = previous.columnVisibility[column.id];
    if (visibility !== undefined) next.columnVisibility[column.id]?.set(visibility.peek());
  }
  return next;
}

/** Reactive surface of the table view over one date range. */
export interface TodoTableController {
  /** The current grid; a new instance whenever the source data rebuilds. */
  readonly grid: Signal<Grid>;
  /** View-facing status derived from the resource state. */
  readonly status: Computed<TodoTableStatus>;
  /** Row count of the filtered set, tracked across grid rebuilds. */
  readonly filteredCount: Computed<number>;
  /** Windowed row source for virtualKeyed, tracked across rebuilds. */
  readonly windowed: WindowedSource<GridRow>;
  /** Forces resource revalidation. Resolves with the settled state. */
  refresh(): Promise<ResourceState<Todo[]>>;
  /** Stops the sync effect. Idempotent. */
  dispose(): void;
}

/**
 * Creates the table controller: owns the todosInRange resource and keeps
 * the grid rebuilt (and view state carried over) as data settles.
 *
 * @param start range start date (ISO)
 * @param end range end date (ISO)
 * @return the reactive controller surface
 */
export function createTodoTableController(start: string, end: string): TodoTableController {
  const todosResource = todosInRange(start, end);
  const grid = signal<Grid>(createTodoGrid([]));

  const sync: Effect = effect(() => {
    const state = todosResource();
    if (state.data === undefined) return;
    grid.set(transferViewState(grid.peek(), createTodoGrid(state.data)));
  });

  const status = computed<TodoTableStatus>(() => {
    const state = todosResource();
    if (state.data !== undefined) return 'ready';
    return state.error !== undefined ? 'error' : 'loading';
  });

  const filteredCount = computed<number>(() => grid().filteredCount());

  const windowed: WindowedSource<GridRow> = {
    count: () => grid().windowed.count(),
    slice: (sliceStart: number, sliceEnd: number): readonly GridRow[] =>
      grid().windowed.slice(sliceStart, sliceEnd),
  };

  return {
    grid,
    status,
    filteredCount,
    windowed,
    refresh: () => todosResource.refresh(),
    dispose: () => sync.dispose(),
  };
}
