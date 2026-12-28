/**
 * Ordito grid layer for the todo table.
 *
 * createGrid (sort, filters, selection, pagination, visibility) over a
 * columnar table built from todosInRange() rows. The controller owns the
 * resource and rebuilds the grid when data arrives, carrying view state
 * (sort, page, filters, visibility) and the selection (keyed by todo id)
 * across the rebuild. It also owns the live-duration tick, the paginated
 * window, the grouped render source, subtask counts and column-config
 * persistence.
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
  type Resource,
  type ResourceState,
  type Signal,
  type Table,
  type WindowedSource,
} from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { todosInRange } from '../../todo_resources';
import { childTodosResource, countSubtasks, type SubtaskCount } from './children';
// GridRow mirrors the unexported core type (walterra/ordito#71).
import type { GridRow } from './table_columns';
import {
  createRowExpansion,
  expandRenderItems,
  groupChildrenById,
  type RowExpansion,
} from './table_expansion';
import {
  TABLE_COLUMNS,
  TABLE_COLUMN_IDS,
  defaultColumnWidth,
  gridColumnDefs,
  hasRunningTracker,
  isTableColumnId,
  todoToRow,
} from './table_columns';
import { groupRows, type RenderItem } from './table_grouping';
import {
  fetchTableColumnIds,
  fetchTableColumnSizes,
  saveTableColumnIds,
  saveTableColumnSizes,
  type TableColumnSizes,
} from './table_preferences';

/** Applies a persisted column configuration to a grid's visibility signals. */
export function applyColumnConfig(grid: Grid, stored: readonly string[]): void {
  const known = stored.filter(isTableColumnId);
  if (known.length === 0) return;
  for (const column of TABLE_COLUMNS) {
    grid.columnVisibility[column.id]?.set(known.includes(column.id));
  }
}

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
 * Selection is carried separately by todo id (the row ids are source row
 * indices, which the rebuild invalidates).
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

/** Maps grid row ids onto their todo ids in one todos list. */
export function selectedTodoIds(grid: Grid, todos: readonly Todo[]): Set<string> {
  const ids = new Set<string>();
  for (const rowId of grid.selected.peek()) {
    const todo = todos[rowId];
    if (todo !== undefined) ids.add(todo._id);
  }
  return ids;
}

/** Maps a set of todo ids onto the grid row ids of the given todos. */
export function rowIdsForTodoIds(
  todoIds: ReadonlySet<string>,
  todos: readonly Todo[],
): Set<number> {
  const rowIds = new Set<number>();
  todos.forEach((todo, index) => {
    if (todoIds.has(todo._id)) rowIds.add(index);
  });
  return rowIds;
}

/** The clamped page window (start/end row indices) of a grid's filtered set. */
export function pageBounds(grid: Grid): { readonly start: number; readonly end: number } {
  const count = grid.filteredCount();
  const size = Math.max(1, Math.floor(grid.pageSize()));
  const pages = Math.max(1, Math.ceil(count / size));
  const page = Math.min(Math.max(0, Math.floor(grid.page())), pages - 1);
  const start = page * size;
  return { start, end: Math.min(start + size, count) };
}

/** Visible column ids of a grid, in display order. */
export function visibleColumnIds(grid: Grid): string[] {
  return TABLE_COLUMNS.filter((column) => grid.columnVisibility[column.id]?.peek() ?? true).map(
    (column) => column.id,
  );
}

/** The minimum width a column can be set to (px). */
export const MIN_COLUMN_WIDTH = 40;

/**
 * Reactive surface of the table view over one date range.
 */
export interface TodoTableController {
  /** The current grid; a new instance whenever the source data rebuilds. */
  readonly grid: Signal<Grid>;
  /** View-facing status derived from the resource state. */
  readonly status: Computed<TodoTableStatus>;
  /** Row count of the filtered set, tracked across grid rebuilds. */
  readonly filteredCount: Computed<number>;
  /** Paginated windowed row source for virtualKeyed. */
  readonly windowed: WindowedSource<GridRow>;
  /** Context-grouped render items over the current page window. */
  readonly grouped: WindowedSource<RenderItem>;
  /** Ticks every second while any todo tracks time; drives live durations. */
  readonly tick: Signal<number>;
  /** Completed/total subtask counts per parent todo id. */
  readonly subtaskCounts: Signal<ReadonlyMap<string, SubtaskCount>>;
  /** Per-column width overrides (px); unset columns use their defaults. */
  readonly columnWidths: Signal<ReadonlyMap<string, number>>;
  /** Subtask-row expansion state and the expanded parents' children. */
  readonly expansion: RowExpansion;
  /** The todo behind a grid row, or undefined while data is stale. */
  todoAt(rowId: number): Todo | undefined;
  /** Toggles one column's visibility and persists the configuration. */
  setColumnVisible(columnId: string, visible: boolean): void;
  /** Width (px) of one column: stored override or the spec default. */
  columnWidth(columnId: string): number;
  /** Sets one column's width (px), clamped to {@link MIN_COLUMN_WIDTH}, and persists it. */
  setColumnWidth(columnId: string, width: number): void;
  /** Forces resource revalidation. Resolves with the settled state. */
  refresh(): Promise<ResourceState<Todo[]>>;
  /** Stops the sync effects. Idempotent. */
  dispose(): void;
}

/** Builds the paginated window over a grid's filtered set. */
function createWindowedSource(grid: Signal<Grid>): WindowedSource<GridRow> {
  return {
    count: (): number => {
      const { start, end } = pageBounds(grid());
      return end - start;
    },
    slice: (sliceStart: number, sliceEnd: number): readonly GridRow[] => {
      const current = grid();
      const { start } = pageBounds(current);
      if (sliceEnd <= sliceStart) return [];
      return current.windowed.slice(start + sliceStart, start + sliceEnd);
    },
  };
}

/** Builds the context-grouped render source over the paginated window. */
function createGroupedSource(
  windowed: WindowedSource<GridRow>,
  expansion: RowExpansion,
): WindowedSource<RenderItem> {
  const items = (): readonly RenderItem[] =>
    expandRenderItems(
      groupRows(windowed.slice(0, windowed.count())),
      expansion.childrenByParent(),
      expansion.expanded(),
    );
  return {
    count: (): number => items().length,
    slice: (sliceStart: number, sliceEnd: number): readonly RenderItem[] =>
      items().slice(sliceStart, sliceEnd),
  };
}

/** Refreshes the children batches of the expanded parents. */
function createChildrenSync(expansion: RowExpansion): Effect {
  return effect(() => {
    const ids = [...expansion.expanded()];
    if (ids.length === 0) {
      expansion.setChildren(new Map());
      return;
    }
    void childTodosResource(ids)
      .refresh()
      .then((settled) => {
        if (settled.data !== undefined) expansion.setChildren(groupChildrenById(settled.data));
      })
      .catch(() => undefined);
  });
}

/** Shared controller state carried across the controller's effects. */
interface ControllerState {
  readonly grid: Signal<Grid>;
  readonly todos: Signal<readonly Todo[]>;
  readonly tick: Signal<number>;
  readonly subtaskCounts: Signal<ReadonlyMap<string, SubtaskCount>>;
  readonly columnWidths: Signal<ReadonlyMap<string, number>>;
  readonly expansion: RowExpansion;
  rememberedSelection: Set<string>;
}

/** Refreshes subtask counts through the keyed children resource. */
function refreshSubtaskCounts(state: ControllerState): void {
  const ids = state.todos.peek().map((todo) => todo._id);
  if (ids.length === 0) return;
  void childTodosResource(ids)
    .refresh()
    .then((settled) => {
      if (settled.data !== undefined) state.subtaskCounts.set(countSubtasks(settled.data));
    })
    .catch(() => undefined);
}

/** Records the current selection keyed by todo id for rebuild carry-over. */
function createSelectionRememberer(state: ControllerState): Effect {
  return effect(() => {
    // Tracked read: re-records whenever the selection signal changes.
    const selected = state.grid().selected();
    const ids = new Set<string>();
    for (const rowId of selected) {
      const todo = state.todos.peek()[rowId];
      if (todo !== undefined) ids.add(todo._id);
    }
    state.rememberedSelection = ids;
  });
}

/** Ticks once per second while any todo tracks time. */
function createTicker(state: ControllerState): Effect {
  return effect((onCleanup) => {
    if (!state.todos().some(hasRunningTracker)) return;
    const timer = setInterval(() => state.tick.set(Date.now()), 1000);
    onCleanup(() => clearInterval(timer));
  });
}

/** Applies the persisted column configuration once loaded. */
function applyPersistedColumns(state: ControllerState): void {
  void fetchTableColumnIds()
    .then((stored) => {
      if (stored !== null) applyColumnConfig(state.grid.peek(), stored);
    })
    .catch(() => undefined);
  void fetchTableColumnSizes()
    .then((sizes) => {
      if (sizes !== null) {
        state.columnWidths.set(new Map(Object.entries(sizes)));
      }
    })
    .catch(() => undefined);
}

/** Derives the view-facing status from the range resource state. */
function createStatus(todosResource: Resource<Todo[]>): Computed<TodoTableStatus> {
  return computed<TodoTableStatus>(() => {
    const settled = todosResource();
    if (settled.data !== undefined) return 'ready';
    return settled.error !== undefined ? 'error' : 'loading';
  });
}

/**
 * Creates the table controller: owns the todosInRange resource and keeps
 * the grid rebuilt (view state and selection carried over) as data
 * settles, refreshes subtask counts, and ticks live durations.
 *
 * @param start range start date (ISO)
 * @param end range end date (ISO)
 * @return the reactive controller surface
 */
export function createTodoTableController(start: string, end: string): TodoTableController {
  const todosResource = todosInRange(start, end);
  const state: ControllerState = {
    grid: signal<Grid>(createTodoGrid([])),
    todos: signal<readonly Todo[]>([]),
    tick: signal<number>(Date.now()),
    subtaskCounts: signal<ReadonlyMap<string, SubtaskCount>>(new Map()),
    columnWidths: signal<ReadonlyMap<string, number>>(new Map()),
    expansion: createRowExpansion(),
    rememberedSelection: new Set<string>(),
  };
  const { grid, todos, tick, subtaskCounts, columnWidths } = state;

  const sync: Effect = effect(() => {
    const resourceState = todosResource();
    if (resourceState.data === undefined) return;
    const next = transferViewState(grid.peek(), createTodoGrid(resourceState.data));
    next.selected.set(rowIdsForTodoIds(state.rememberedSelection, resourceState.data));
    grid.set(next);
    todos.set(resourceState.data);
    refreshSubtaskCounts(state);
  });

  const rememberSelection = createSelectionRememberer(state);
  const ticker = createTicker(state);
  const childrenSync = createChildrenSync(state.expansion);
  applyPersistedColumns(state);

  const status = createStatus(todosResource);

  const windowed = createWindowedSource(grid);
  const grouped = createGroupedSource(windowed, state.expansion);

  return {
    grid,
    status,
    filteredCount: computed<number>(() => grid().filteredCount()),
    windowed,
    grouped,
    tick,
    subtaskCounts,
    columnWidths,
    expansion: state.expansion,
    todoAt: (rowId: number): Todo | undefined => todos.peek()[rowId],
    setColumnVisible: (columnId: string, visible: boolean): void => {
      const current = grid();
      current.columnVisibility[columnId]?.set(visible);
      void saveTableColumnIds(visibleColumnIds(current)).catch(() => undefined);
    },
    columnWidth: (columnId: string): number =>
      // Tracked read: template bindings recompute when the widths change.
      columnWidths().get(columnId) ?? defaultColumnWidth(columnId),
    setColumnWidth: (columnId: string, width: number): void => {
      const clamped = Math.max(MIN_COLUMN_WIDTH, Math.round(width));
      if (columnWidths.peek().get(columnId) === clamped) return;
      const next = new Map(columnWidths.peek());
      next.set(columnId, clamped);
      columnWidths.set(next);
      const sizes: TableColumnSizes = Object.fromEntries(next);
      void saveTableColumnSizes(sizes).catch(() => undefined);
    },
    refresh: () => todosResource.refresh(),
    dispose: () => {
      sync.dispose();
      rememberSelection.dispose();
      ticker.dispose();
      childrenSync.dispose();
    },
  };
}
