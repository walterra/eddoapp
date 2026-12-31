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
  DEFAULT_ROW_ID_COLUMN,
  computed,
  createGrid,
  effect,
  signal,
  table,
  type Computed,
  type Effect,
  type Grid,
  type GridWindowedItem,
  type Resource,
  type ResourceState,
  type Signal,
  type Table,
  type WindowedSource,
} from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { todosInRange } from '../../todo_resources';
import { childTodosResource, countSubtasks, type SubtaskCount } from './children';
import {
  applyColumnConfig,
  applyPersistedColumns,
  createColumnApi,
  createColumnWidths,
} from './table_column_config';
import {
  DEFAULT_TABLE_COLUMNS,
  TABLE_COLUMN_IDS,
  gridColumnDefs,
  hasRunningTracker,
  todoToRow,
  type GridRow,
} from './table_columns';
import {
  createRowExpansion,
  expandRenderItems,
  groupChildrenById,
  type RowExpansion,
} from './table_expansion';
import {
  contextGroupLabel,
  sortTodosByContext,
  toGroupHeader,
  type RenderItem,
} from './table_grouping';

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

/** A todo grid whose windowed source emits native grouped items (#100). */
export type GroupedTodoGrid = Grid<GridWindowedItem>;

/**
 * Creates the todo grid with native context grouping: headers carry the
 * per-context duration and row count from the group aggregate. Group
 * headers appear in the source rows' context order, so callers pass
 * todos ordered by {@link sortTodosByContext}.
 */
export function createGroupedTodoGrid(todos: readonly Todo[]): GroupedTodoGrid {
  return createGrid(todosToTable(todos), gridColumnDefs(), {
    groupBy: { column: 'context', aggregate: contextGroupLabel },
  });
}

/**
 * Carries sort, pagination, filter and visibility state onto a rebuilt grid.
 * Selection is carried separately by todo id (the row ids are source row
 * indices, which the rebuild invalidates).
 */
export function transferViewState<TItem>(previous: Grid<TItem>, next: Grid<TItem>): Grid<TItem> {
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

/**
 * Reactive surface of the table view over one date range.
 */
export interface TodoTableController {
  /** The current grid; a new instance whenever the source data rebuilds. */
  readonly grid: Signal<GroupedTodoGrid>;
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
  /** Sets one column's width (px) and persists it; see table_column_config. */
  setColumnWidth(columnId: string, width: number): void;
  /** Forces resource revalidation. Resolves with the settled state. */
  refresh(): Promise<ResourceState<Todo[]>>;
  /** Stops the sync effects. Idempotent. */
  dispose(): void;
}

/** Builds the paginated window over a grid's current page rows. */
function createWindowedSource(grid: Signal<GroupedTodoGrid>): WindowedSource<GridRow> {
  return {
    count: (): number => grid().rows().length,
    slice: (sliceStart: number, sliceEnd: number): readonly GridRow[] => {
      if (sliceEnd <= sliceStart) return [];
      return grid().rows().slice(sliceStart, sliceEnd);
    },
  };
}

/**
 * Maps the native grouped sequence onto render items, keeping the group
 * headers and rows of the current page window (grouping windows the whole
 * filtered set; pagination windows the rows). Reads grid.rows reactively,
 * so page and sort changes re-render the grouped source.
 */
function pageRenderItems(grid: GroupedTodoGrid): readonly RenderItem[] {
  const pageIds = new Set(grid.rows().map((row) => Number(row[DEFAULT_ROW_ID_COLUMN])));
  const items: RenderItem[] = [];
  const sequence = grid.windowed.slice(0, grid.windowed.count());
  for (const item of sequence) {
    if (item.kind === 'group') {
      if (item.rowIds.some((rowId) => pageIds.has(rowId))) items.push(toGroupHeader(item));
      continue;
    }
    if (pageIds.has(Number(item.row[DEFAULT_ROW_ID_COLUMN]))) {
      items.push({ kind: 'row', row: item.row });
    }
  }
  return items;
}

/**
 * Resolves the todo id behind one projected grid row.
 *
 * Projected rows drop hidden columns, so the always-present `$rowId` index
 * resolves the source todo; the row id keeps keys unique while data is stale.
 *
 * @param todos the source todos in row order
 * @param row the projected grid row
 * @return the todo id, or a `row:<rowId>` fallback key
 */
function rowTodoId(todos: readonly Todo[], row: GridRow): string {
  const rowId = Number(row[DEFAULT_ROW_ID_COLUMN]);
  return todos[rowId]?._id ?? `row:${rowId}`;
}

/**
 * Builds the context-grouped render source over the paginated window.
 * Expansion is a row-level injection around the native grouped items:
 * expanded rows' children splice in below them (table_expansion.ts).
 * The expansion signals read reactively, so toggling re-renders.
 */
function createGroupedSource(
  grid: Signal<GroupedTodoGrid>,
  expansion: RowExpansion,
  resolveTodoId: (row: GridRow) => string,
): WindowedSource<RenderItem> {
  const items = (): readonly RenderItem[] =>
    expandRenderItems(
      pageRenderItems(grid()),
      expansion.childrenByParent(),
      expansion.expanded(),
      resolveTodoId,
    );
  return {
    count: (): number => items().length,
    slice: (sliceStart: number, sliceEnd: number): readonly RenderItem[] =>
      sliceEnd <= sliceStart ? [] : items().slice(sliceStart, sliceEnd),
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
  readonly grid: Signal<GroupedTodoGrid>;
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

/** Derives the view-facing status from the range resource state. */
function createStatus(todosResource: Resource<Todo[]>): Computed<TodoTableStatus> {
  return computed<TodoTableStatus>(() => {
    const settled = todosResource();
    if (settled.data !== undefined) return 'ready';
    return settled.error !== undefined ? 'error' : 'loading';
  });
}

/**
 * Rebuilds the grid when the range resource settles, carrying view state
 * and the selection (keyed by todo id) over. Source rows are ordered by
 * context so the native group headers appear alphabetically; todo ids
 * index the same ordered list (todoAt, selection carry-over).
 *
 * @param state the controller state
 * @param todosResource the range resource to track
 * @return the sync effect
 */
function createGridSync(state: ControllerState, todosResource: Resource<Todo[]>): Effect {
  return effect(() => {
    const resourceState = todosResource();
    if (resourceState.data === undefined) return;
    const ordered = sortTodosByContext(resourceState.data);
    const previous = state.grid.peek();
    const next = transferViewState(previous, createGroupedTodoGrid(ordered));
    for (const key of previous.collapsedGroups.peek()) next.toggleGroup(key);
    next.selected.set(rowIdsForTodoIds(state.rememberedSelection, ordered));
    state.grid.set(next);
    state.todos.set(ordered);
    refreshSubtaskCounts(state);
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
    grid: signal<GroupedTodoGrid>(createGroupedTodoGrid([])),
    todos: signal<readonly Todo[]>([]),
    tick: signal<number>(Date.now()),
    subtaskCounts: signal<ReadonlyMap<string, SubtaskCount>>(new Map()),
    columnWidths: createColumnWidths(),
    expansion: createRowExpansion(),
    rememberedSelection: new Set<string>(),
  };

  const effects = [
    createGridSync(state, todosResource),
    createSelectionRememberer(state),
    createTicker(state),
    createChildrenSync(state.expansion),
  ];
  applyColumnConfig(state.grid.peek(), DEFAULT_TABLE_COLUMNS);
  applyPersistedColumns(state);

  const columns = createColumnApi(state);
  const windowed = createWindowedSource(state.grid);
  const grouped = createGroupedSource(state.grid, state.expansion, (row) =>
    rowTodoId(state.todos.peek(), row),
  );

  return {
    grid: state.grid,
    status: createStatus(todosResource),
    filteredCount: computed<number>(() => state.grid().filteredCount()),
    windowed,
    grouped,
    tick: state.tick,
    subtaskCounts: state.subtaskCounts,
    columnWidths: state.columnWidths,
    expansion: state.expansion,
    todoAt: (rowId: number): Todo | undefined => state.todos.peek()[rowId],
    setColumnVisible: columns.setColumnVisible,
    columnWidth: columns.columnWidth,
    setColumnWidth: columns.setColumnWidth,
    refresh: () => todosResource.refresh(),
    dispose: (): void => {
      for (const sync of effects) sync.dispose();
    },
  };
}
