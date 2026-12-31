/**
 * Board state for the ordito board view: signals, computeds, and actions.
 *
 * Owns the keyed resources (range todos, overlapping activities, subtask
 * counts, active ids), the merged-columns computed, the mutation error
 * store, and every board action: completion and time-tracking toggles, and
 * context/due-date moves (applied from drag and keyboard commits alike).
 * Range navigation and filters belong to the toolbar filter bar; the query
 * range arrives from the island settings at mount.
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
  todosInRange,
  toggleCompletedMutation,
  updateTodoMutation,
} from '../../todo_resources';
import { activitiesResource } from './activities';
import { buildMergedBoardColumns, type MergedColumn } from './board_activity_merge';
import { subtaskCountsResource, type SubtaskCount } from './board_children';
import {
  weekRange,
  type CompletionStatus,
  type DateRange,
  type TimeTrackingStatus,
} from './board_columns';
import { applyDrop, type BoardDropTarget } from './board_dnd';
import { createBoardErrorStore, type BoardErrorStore } from './board_errors';
import { openSubtasksPopover } from './board_subtasks_popover';
import { toggleTimeTrackingMutation } from './time_tracking';

/** Host filter signals the board reacts to (empty selections mean "no filter"). */
export interface BoardFilterSources {
  /** Completion status filter signal; defaults to 'all'. */
  readonly status?: Signal<CompletionStatus>;
  /** Selected-context filter signal; empty means every context. */
  readonly contexts?: Signal<readonly string[]>;
  /** Selected-tag filter signal; empty means every tag combination. */
  readonly tags?: Signal<readonly string[]>;
  /** Time-tracking filter signal; defaults to 'all'. */
  readonly timeTracking?: Signal<TimeTrackingStatus>;
}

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
  /** Toolbar filter signals the board applies; defaults to no filtering. */
  filters?: BoardFilterSources;
}

/** Reactive state and actions shared by every part of the board template. */
export interface BoardState {
  /** Display timezone for scheduled-time badges and activity windows. */
  readonly timeZone: string;
  readonly todos: Signal<Resource<Todo[]>>;
  readonly activities: Signal<Resource<Activity[]>>;
  readonly subtaskCounts: Signal<Resource<Map<string, SubtaskCount>>>;
  readonly active: Resource<string[]>;
  readonly errors: BoardErrorStore;
  readonly status: Signal<CompletionStatus>;
  readonly selectedContexts: Signal<readonly string[]>;
  readonly selectedTags: Signal<readonly string[]>;
  readonly timeTracking: Signal<TimeTrackingStatus>;
  readonly columns: Computed<MergedColumn[]>;
  readonly activeIds: Computed<ReadonlySet<string>>;
  readonly countsById: Computed<Map<string, SubtaskCount>>;
  toggleCompleted(todo: Todo): void;
  toggleTracking(todo: Todo): Promise<void>;
  showSubtasks(todo: Todo, anchor: Element): void;
  moveTodo(todoId: string, target: BoardDropTarget): void;
}

/**
 * Applies a drag or keyboard-commit drop as a todo move via PUT.
 *
 * Reads the todo from the current range data, runs the pure move computation,
 * and skips the server call for no-ops. Failures roll back optimistically and
 * report into the board's error store.
 *
 * @param todos the range todos resource signal
 * @param errors the board's mutation error store
 * @param todoId the moved todo's id
 * @param target the drop target
 */
function applyTodoMove(
  todos: Signal<Resource<Todo[]>>,
  errors: BoardErrorStore,
  todoId: string,
  target: BoardDropTarget,
): void {
  const todo = (todos()().data ?? []).find((entry) => entry._id === todoId);
  if (!todo) return;
  const updated = applyDrop(todo, target);
  if (!updated) return;
  void updateTodoMutation()
    .run(updated)
    .catch((error: unknown) => {
      console.error('board: move failed', error);
      errors.report('Could not move todo', error);
    });
}

/** Picks provided filter signals or fresh unfiltered defaults. */
function createFilterSignals(options: BoardViewOptions) {
  const filters = options.filters;
  return {
    status: filters?.status ?? signal<CompletionStatus>('all'),
    selectedContexts: filters?.contexts ?? signal<readonly string[]>([]),
    selectedTags: filters?.tags ?? signal<readonly string[]>([]),
    timeTracking: filters?.timeTracking ?? signal<TimeTrackingStatus>('all'),
  };
}

/** Creates the board's range and resource signals. */
function createBoardSignals(options: BoardViewOptions) {
  const now = options.now ?? new Date();
  const timeZone = options.timeZone ?? getSystemTimeZone();
  const initialRange = options.range ?? weekRange(now);
  return {
    todos: signal<Resource<Todo[]>>(todosInRange(initialRange.start, initialRange.end)),
    activities: signal<Resource<Activity[]>>(
      activitiesResource(initialRange.start, initialRange.end, timeZone),
    ),
    subtaskCounts: signal<Resource<Map<string, SubtaskCount>>>(subtaskCountsResource([])),
    active: activeTodoIdsResource(),
    errors: createBoardErrorStore(),
    ...createFilterSignals(options),
  };
}

/** Creates the board's computeds over its signals. */
function createBoardComputeds(signals: ReturnType<typeof createBoardSignals>) {
  const todosState = computed<ResourceState<Todo[]>>(() => signals.todos()());
  const activitiesState = computed<ResourceState<Activity[]>>(() => signals.activities()());
  const activeIds = computed<ReadonlySet<string>>(() => new Set(signals.active().data ?? []));
  const columns = computed<MergedColumn[]>(() =>
    buildMergedBoardColumns(todosState().data ?? [], activitiesState().data ?? [], {
      contexts: signals.selectedContexts(),
      tags: signals.selectedTags(),
      status: signals.status(),
      timeTracking: signals.timeTracking(),
      trackingActiveIds: [...activeIds()],
    }),
  );
  // The signal holds a Resource; calling it again reads its state.
  const countsById = computed<Map<string, SubtaskCount>>(() => {
    return new Map(signals.subtaskCounts()().data ?? []);
  });
  return { columns, activeIds, countsById };
}

/** Creates the per-item actions (toggles, popover, moves). */
function createItemActions(signals: ReturnType<typeof createBoardSignals>) {
  const toggle = toggleCompletedMutation();
  const tracking = toggleTimeTrackingMutation();
  return {
    toggleCompleted: (todo: Todo): void => {
      void toggle.run({ todo }).catch((error: unknown) => {
        console.error('board: completion toggle failed', error);
        signals.errors.report('Could not update todo', error);
      });
    },
    toggleTracking: async (todo: Todo): Promise<void> => {
      try {
        await tracking.run({ todo });
      } catch (error: unknown) {
        console.error('board: time tracking failed', error);
        signals.errors.report('Could not update time tracking', error);
      }
    },
    showSubtasks: (todo: Todo, anchor: Element): void => {
      openSubtasksPopover(todo._id, anchor);
    },
    moveTodo: (todoId: string, target: BoardDropTarget): void =>
      applyTodoMove(signals.todos, signals.errors, todoId, target),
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
  const itemActions = createItemActions(signals);
  return {
    timeZone: options.timeZone ?? getSystemTimeZone(),
    todos: signals.todos,
    activities: signals.activities,
    subtaskCounts: signals.subtaskCounts,
    active: signals.active,
    errors: signals.errors,
    status: signals.status,
    selectedContexts: signals.selectedContexts,
    selectedTags: signals.selectedTags,
    timeTracking: signals.timeTracking,
    columns: computeds.columns,
    activeIds: computeds.activeIds,
    countsById: computeds.countsById,
    toggleCompleted: itemActions.toggleCompleted,
    toggleTracking: itemActions.toggleTracking,
    showSubtasks: itemActions.showSubtasks,
    moveTodo: itemActions.moveTodo,
  };
}
