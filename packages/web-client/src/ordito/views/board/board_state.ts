/**
 * Board state for the ordito board view: signals, computeds, and actions.
 *
 * Owns the range/selection signals, the keyed resources (range todos,
 * overlapping activities, subtask counts, contexts, tags, active ids), the
 * merged-columns computed, and every board action: range navigation, filters,
 * completion and time-tracking toggles, and drag-and-drop moves.
 */

import {
  computed,
  signal,
  type Computed,
  type Resource,
  type ResourceState,
  type Signal,
} from '@orditojs/core';

import { getSystemTimeZone, type Activity, type Todo } from '@eddo/core-shared';

import {
  activeTodoIdsResource,
  contextsResource,
  tagsResource,
  todosInRange,
  toggleCompletedMutation,
  updateTodoMutation,
} from '../../todo_resources';
import { activitiesResource } from './activities';
import { buildMergedBoardColumns, type MergedColumn } from './board_activity_merge';
import { subtaskCountsResource, type SubtaskCount } from './board_children';
import { weekRange, type CompletionStatus, type DateRange } from './board_columns';
import { applyDrop, createBoardDragController, type BoardDragController } from './board_dnd';
import { openSubtasksPopover } from './board_subtasks_popover';
import {
  formatRangeLabel,
  rangeForSelection,
  shiftRangeByPeriod,
  type TimeRangePeriod,
  type TimeRangeSelection,
} from './time_range';
import { toggleTimeTrackingMutation } from './time_tracking';

/** Options for the board view mount. */
export interface BoardViewOptions {
  /** Initial query range; defaults to the week containing `now`. */
  range?: DateRange;
  /** Reference date for default range calculations ("Today", periods). */
  now?: Date;
  /** IANA timezone for activity windows; defaults to the system zone. */
  timeZone?: string;
  /** Connect the live changes feed; disable in tests without a server. */
  live?: boolean;
}

/** Reactive state and actions shared by every part of the board template. */
export interface BoardState {
  readonly range: Signal<DateRange>;
  readonly selection: Signal<TimeRangeSelection>;
  readonly todos: Signal<Resource<Todo[]>>;
  readonly activities: Signal<Resource<Activity[]>>;
  readonly subtaskCounts: Signal<Resource<Map<string, SubtaskCount>>>;
  readonly contexts: Resource<string[]>;
  readonly tags: Resource<string[]>;
  readonly active: Resource<string[]>;
  readonly status: Signal<CompletionStatus>;
  readonly selectedContexts: Signal<string[]>;
  readonly selectedTags: Signal<string[]>;
  readonly columns: Computed<MergedColumn[]>;
  readonly activeIds: Computed<ReadonlySet<string>>;
  readonly countsById: Computed<Map<string, SubtaskCount>>;
  readonly drag: BoardDragController;
  rangeLabel(): string;
  canShift(): boolean;
  setRange(next: DateRange): void;
  shift(steps: number): void;
  today(): void;
  selectPeriod(period: TimeRangePeriod): void;
  applyCustom(start: string, end: string): void;
  toggleContext(context: string): void;
  toggleTag(tag: string): void;
  toggleCompleted(todo: Todo): void;
  toggleTracking(todo: Todo): void;
  showSubtasks(todo: Todo, anchor: Element): void;
}

/** Applies a transform to a todo from the current range data via PUT. */
function applyTodoMove(
  todos: Signal<Resource<Todo[]>>,
  todoId: string,
  transform: (todo: Todo) => Todo | null,
): void {
  const todo = (todos()().data ?? []).find((entry) => entry._id === todoId);
  if (!todo) return;
  const updated = transform(todo);
  if (!updated) return;
  void updateTodoMutation()
    .run(updated)
    .catch((error: unknown) => console.error('board: move failed', error));
}

/** Creates the board's range and resource signals. */
function createBoardSignals(options: BoardViewOptions) {
  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? getSystemTimeZone();
  const initialRange = options.range ?? weekRange(now);
  return {
    now,
    timeZone,
    range: signal<DateRange>(initialRange),
    selection: signal<TimeRangeSelection>({ type: 'week' }),
    todos: signal<Resource<Todo[]>>(todosInRange(initialRange.start, initialRange.end)),
    activities: signal<Resource<Activity[]>>(
      activitiesResource(initialRange.start, initialRange.end, timeZone),
    ),
    subtaskCounts: signal<Resource<Map<string, SubtaskCount>>>(subtaskCountsResource([])),
    contexts: contextsResource(),
    tags: tagsResource(),
    active: activeTodoIdsResource(),
    status: signal<CompletionStatus>('all'),
    selectedContexts: signal<string[]>([]),
    selectedTags: signal<string[]>([]),
  };
}

/** Creates the board's computeds over its signals. */
function createBoardComputeds(signals: ReturnType<typeof createBoardSignals>) {
  const todosState = computed<ResourceState<Todo[]>>(() => signals.todos()());
  const activitiesState = computed<ResourceState<Activity[]>>(() => signals.activities()());
  const columns = computed<MergedColumn[]>(() =>
    buildMergedBoardColumns(todosState().data ?? [], activitiesState().data ?? [], {
      contexts: signals.selectedContexts(),
      tags: signals.selectedTags(),
      status: signals.status(),
    }),
  );
  const activeIds = computed<ReadonlySet<string>>(() => new Set(signals.active().data ?? []));
  // The signal holds a Resource; calling it again reads its state.
  const countsById = computed<Map<string, SubtaskCount>>(() => {
    return new Map(signals.subtaskCounts()().data ?? []);
  });
  return { columns, activeIds, countsById };
}

/** Creates the range navigation actions (shift, today, period, custom). */
function createRangeActions(signals: ReturnType<typeof createBoardSignals>) {
  const setRange = (next: DateRange): void => {
    signals.todos.set(todosInRange(next.start, next.end));
    signals.activities.set(activitiesResource(next.start, next.end, signals.timeZone));
    signals.range.set(next);
    void signals.todos.peek().refresh();
    void signals.activities.peek().refresh();
  };
  return {
    setRange,
    shift: (steps: number): void =>
      setRange(shiftRangeByPeriod(signals.range.peek(), signals.selection.peek().type, steps)),
    today: (): void => {
      signals.selection.set({ type: 'week' });
      setRange(weekRange(signals.now));
    },
    selectPeriod: (period: TimeRangePeriod): void => {
      signals.selection.set({ type: period });
      if (period !== 'custom') setRange(rangeForSelection(signals.now, { type: period }));
    },
    applyCustom: (start: string, end: string): void => {
      const selection: TimeRangeSelection = { type: 'custom', startDate: start, endDate: end };
      signals.selection.set(selection);
      setRange(rangeForSelection(signals.now, selection));
    },
  };
}

/** Creates the per-item actions (filters, toggles, popover, drag moves). */
function createItemActions(signals: ReturnType<typeof createBoardSignals>) {
  const toggle = toggleCompletedMutation();
  const tracking = toggleTimeTrackingMutation();
  const toggleIn = (target: Signal<string[]>, value: string): void =>
    target.update((current) =>
      current.includes(value) ? current.filter((entry) => entry !== value) : [...current, value],
    );
  return {
    toggleContext: (context: string): void => toggleIn(signals.selectedContexts, context),
    toggleTag: (tag: string): void => toggleIn(signals.selectedTags, tag),
    toggleCompleted: (todo: Todo): void => {
      void toggle
        .run({ todo })
        .catch((error: unknown) => console.error('board: completion toggle failed', error));
    },
    toggleTracking: (todo: Todo): void => {
      void tracking
        .run({ todo })
        .catch((error: unknown) => console.error('board: time tracking failed', error));
    },
    showSubtasks: (todo: Todo, anchor: Element): void => {
      openSubtasksPopover(todo._id, anchor);
    },
    drag: createBoardDragController({
      onDropOnDate: (todoId, context, date) =>
        applyTodoMove(signals.todos, todoId, (todo) =>
          applyDrop(todo, { kind: 'date', context, date }),
        ),
      onDropOnColumn: (todoId, context) =>
        applyTodoMove(signals.todos, todoId, (todo) =>
          applyDrop(todo, { kind: 'column', context }),
        ),
    }),
  };
}

/**
 * Creates the board's signals, computeds, and actions.
 *
 * @param options mount options (range, reference date, timezone)
 * @return the board state consumed by the templates
 */
export function createBoardState(options: BoardViewOptions): BoardState {
  const signals = createBoardSignals(options);
  const computeds = createBoardComputeds(signals);
  const rangeActions = createRangeActions(signals);
  const itemActions = createItemActions(signals);
  return {
    range: signals.range,
    selection: signals.selection,
    todos: signals.todos,
    activities: signals.activities,
    subtaskCounts: signals.subtaskCounts,
    contexts: signals.contexts,
    tags: signals.tags,
    active: signals.active,
    status: signals.status,
    selectedContexts: signals.selectedContexts,
    selectedTags: signals.selectedTags,
    columns: computeds.columns,
    activeIds: computeds.activeIds,
    countsById: computeds.countsById,
    drag: itemActions.drag,
    rangeLabel: (): string => formatRangeLabel(signals.selection(), signals.range()),
    canShift: (): boolean => signals.selection().type !== 'all-time',
    setRange: rangeActions.setRange,
    shift: rangeActions.shift,
    today: rangeActions.today,
    selectPeriod: rangeActions.selectPeriod,
    applyCustom: rangeActions.applyCustom,
    toggleContext: itemActions.toggleContext,
    toggleTag: itemActions.toggleTag,
    toggleCompleted: itemActions.toggleCompleted,
    toggleTracking: itemActions.toggleTracking,
    showSubtasks: itemActions.showSubtasks,
  };
}
