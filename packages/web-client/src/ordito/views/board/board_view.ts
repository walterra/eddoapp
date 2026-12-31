/**
 * Ordito board view: a Kanban layout of todos grouped by GTD context.
 *
 * State lives in board_state.ts (keyed resources, merged columns, actions);
 * this module renders the template: columns, date groups, cards, the error
 * banner, the empty notice, and the download-json link. The toolbar filter
 * bar owns range navigation and filters. Moves are wired
 * through ordito's drag-and-drop primitives (board_dnd.ts) — pointer drag and
 * the keyboard move mode share one code path. Mutations: optimistic
 * completion toggle, time-tracking start/stop, and context/due-date moves;
 * failures roll back and surface in the error banner. The changes bridge
 * revalidates every cached resource on server events.
 *
 * The view carries its own semantic `ob-*` classes, styled by the
 * `ob_styles.ts` stylesheet that `mount` injects alongside the markup.
 */

import {
  computed,
  effect,
  effectScope,
  html,
  keyed,
  mount as mountTemplate,
  signal,
  type Computed,
  type Resource,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { ClockIcon } from '@orditojs/icons';

import { type Todo } from '@eddo/core-shared';

import { startChangesBridge, type ChangesBridge } from '../../changes_bridge';
import { fetchTrackerVersion, isKeyFetching } from '../../fetch_tracker';
import { ensureObStyles } from '../ob_styles';
import { type BoardEntry, type MergedColumn, type MergedDateGroup } from './board_activity_merge';
import { todoCard } from './board_card';
import { ensureBoardCardStyles } from './board_card_styles';
import { subtaskCountsResource, type SubtaskCount } from './board_children';
import { wireBoardDnd } from './board_dnd';
import { boardErrorBanner } from './board_error_banner';
import { createBoardState, type BoardState, type BoardViewOptions } from './board_state';

/** Sums the todo count of one column across its date groups. */
function columnCount(column: MergedColumn): number {
  return column.groups.reduce((total, group) => total + group.entries.length, 0);
}

/** Card identity; mutable display fields participate so edited cards re-render. */
function cardKey(entry: BoardEntry): string {
  if (entry.kind === 'activity') {
    return `${entry.todo._id}:activity:${entry.activity?.from ?? ''}`;
  }
  const todo = entry.todo;
  return [
    todo._id,
    todo.completed === null ? 'open' : 'done',
    todo.title,
    todo.due,
    todo.scheduledTime ?? '',
    todo.scheduledTimeZone ?? '',
    todo.link ? 'link' : 'nolink',
    todo.tags.join(','),
  ].join(':');
}

/** Builds one card with its reactive active-timer and subtask state. */
function cardRenderer(
  state: BoardState,
  tick: Signal<number>,
): (entry: BoardEntry, date: string) => TemplateResult {
  return (entry: BoardEntry, date: string): TemplateResult =>
    todoCard(entry.todo, {
      isActive: computed(() => state.activeIds().has(entry.todo._id)),
      timeTrackingActive: computed(() => state.activeIds().size > 0),
      timeZone: state.timeZone,
      liveActive: computed<Todo['active']>(
        () =>
          (state.todos()().data ?? []).find((item) => item._id === entry.todo._id)?.active ??
          entry.todo.active,
      ),
      tick,
      activeDate: date,
      subtaskCount: computed<SubtaskCount | undefined>(() =>
        state.countsById().get(entry.todo._id),
      ),
      onToggle: state.toggleCompleted,
      onToggleTracking: state.toggleTracking,
      onShowSubtasks: state.showSubtasks,
    });
}

/**
 * Builds the activity-only row for a tracked todo absent from its group.
 *
 * Read-only by design, mirroring React's TodoListElement: activity rows
 * carry no completion toggle, tracker button, subtask indicator, or drag
 * bindings — time was already logged against them.
 */
function activityRow(entry: BoardEntry): TemplateResult {
  return html`<li
    class="ob-card ob-card--activity"
    data-todo-id=${entry.todo._id}
    data-completed=${String(entry.todo.completed !== null)}
    title="Tracked time (read-only)"
  >
    ${ClockIcon({ size: '1em', title: 'Tracked time' })}
    <span class="ob-card__title">${entry.todo.title}</span>
  </li>`;
}

/** Renders one merged entry as a card or an activity-only row. */
function entryRenderer(
  state: BoardState,
  tick: Signal<number>,
): (entry: BoardEntry, date: string) => TemplateResult {
  const cards = cardRenderer(state, tick);
  return (entry: BoardEntry, date: string): TemplateResult =>
    entry.kind === 'activity' ? activityRow(entry) : cards(entry, date);
}

/** Finds the live date group for a context/date pair at render time. */
function liveDateGroup(
  state: BoardState,
  context: string,
  group: MergedDateGroup,
): Computed<MergedDateGroup> {
  return computed(
    () =>
      state
        .columns()
        .find((column) => column.context === context)
        ?.groups.find((entry) => entry.date === group.date) ?? group,
  );
}

/** Builds one date group: date header, duration, drop zone, keyed entries. */
function dateGroupRenderer(
  state: BoardState,
  context: string,
  tick: Signal<number>,
): (group: MergedDateGroup) => TemplateResult {
  return (group: MergedDateGroup): TemplateResult => {
    const current = liveDateGroup(state, context, group);
    const entries = computed<BoardEntry[]>(() => current().entries);
    const duration = computed(() => current().duration);
    const renderEntry = entryRenderer(state, tick);
    return html`<div class="ob-board__date-group" data-date=${group.date} data-context=${context}>
      <h4 class="ob-board__date">
        ${group.date} <span class="ob-board__duration">${duration}</span>
      </h4>
      ${keyed(entries, { key: cardKey }, (entry) => renderEntry(entry, group.date))}
    </div>`;
  };
}

/** Builds one context column: header with duration, drop zone, date groups. */
function columnRenderer(
  state: BoardState,
  tick: Signal<number>,
): (column: MergedColumn) => TemplateResult {
  return (column: MergedColumn): TemplateResult => {
    // keyed() keeps an item's template across data updates, so header values
    // must be reactive bindings, not static interpolations.
    const current = computed(
      () => state.columns().find((entry) => entry.context === column.context) ?? column,
    );
    const groups = computed(() => current().groups);
    const count = computed(() => columnCount(current()));
    const duration = computed(() => current().duration);
    const renderGroup = dateGroupRenderer(state, column.context, tick);
    return html` <section
      class="ob-board__column"
      data-testid="kanban-column"
      data-context=${column.context}
    >
      <header class="ob-board__column-header">
        <h3 class="ob-board__context-name">${column.context}</h3>
        <span class="ob-board__column-count">${count}</span>
        <span class="ob-board__duration">${duration}</span>
      </header>
      ${keyed(groups, { key: (group) => group.date }, renderGroup)}
    </section>`;
  };
}

/** Builds the data URL behind the download-json link (React parity). */
function downloadHref(todos: Todo[]): string {
  return 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(todos, null, 2));
}

/** Empty-notice contents: one heading plus an optional description line. */
interface EmptyNotice {
  /** Heading text; the loading/error strings stand alone. */
  readonly title: string;
  /** Secondary line; empty for loading/error notices. */
  readonly description: string;
}

/** Whether any toolbar filter narrows the board. */
function hasActiveFilters(state: BoardState): boolean {
  return (
    state.selectedContexts().length > 0 ||
    state.selectedTags().length > 0 ||
    state.status() !== 'all' ||
    state.timeTracking() !== 'all'
  );
}

/**
 * Computes the empty-state notice for a rendered board.
 *
 * Distinguishes the three no-column cases: a failed first load, an in-flight
 * (or still-to-start) fetch, and a genuinely empty range — the empty range
 * mirrors React's EmptyState title and filter-aware description. Reactivity
 * spans the board computeds, the todos resource state, the filter signals,
 * and the fetch tracker.
 *
 * @param state the board state
 * @return computed notice contents; empty title while columns render
 */
function emptyNotice(state: BoardState): Computed<EmptyNotice> {
  return computed<EmptyNotice>(() => {
    if (state.columns().length > 0) return { title: '', description: '' };
    const todos = state.todos()();
    // Track the inflight-fetch kernel signal so the notice flips with fetches.
    void fetchTrackerVersion();
    const todosKey = state.todos.peek().key;
    if (todos.error !== undefined && todos.data === undefined) {
      return { title: 'Could not load todos for this range.', description: '' };
    }
    if (todos.data === undefined || isKeyFetching(todosKey)) {
      return { title: 'Loading todos…', description: '' };
    }
    return hasActiveFilters(state)
      ? {
          title: 'No todos found',
          description: 'Try adjusting your filters or select a different time range.',
        }
      : { title: 'No todos found', description: 'Get started by adding your first todo above.' };
  });
}

/** Builds the board template: banner, columns, empty notice, download link. */
function boardView(state: BoardState, tick: Signal<number>): TemplateResult {
  const isEmpty = computed(() => state.columns().length === 0);
  const notice = emptyNotice(state);
  const href = computed(() => downloadHref(state.todos()().data ?? []));
  return html`<div class="ob-board">
    ${boardErrorBanner(state.errors.error, state.errors.dismiss)}
    <div class="ob-board__columns">
      ${keyed(state.columns, { key: (column) => column.context }, columnRenderer(state, tick))}
      <p class="ob-board__empty" data-testid="board-empty" hidden=${computed(() => !isEmpty())}>
        <strong>${computed(() => notice().title)}</strong>
        <span>${computed(() => notice().description)}</span>
      </p>
    </div>
    <a class="ob-board__download" download="todos.json" href=${href}>download json</a>
  </div>`;
}

/**
 * Starts a one-second tick while any todo tracks time.
 *
 * The tick drives every active card's live duration readout; it stays stopped
 * while no tracker runs. The returned function also stops the interval.
 *
 * @param scope the mount effect scope owning the tick effect
 * @param activeIds the board's running-tracker ids
 * @param tick the tick signal the card readouts read
 * @return teardown stopping the interval
 */
function watchActiveTick(
  scope: ReturnType<typeof effectScope>,
  activeIds: Computed<ReadonlySet<string>>,
  tick: Signal<number>,
): () => void {
  let interval: ReturnType<typeof setInterval> | undefined;
  scope.run(() => {
    effect(() => {
      const anyActive = activeIds().size > 0;
      if (anyActive && interval === undefined) {
        interval = setInterval(() => tick.update((value) => value + 1), 1000);
      } else if (!anyActive && interval !== undefined) {
        clearInterval(interval);
        interval = undefined;
      }
    });
  });
  return () => {
    if (interval !== undefined) clearInterval(interval);
    interval = undefined;
  };
}

/** Keeps the subtask-count resource in step with the visible todos. */
function watchSubtaskCounts(state: BoardState): void {
  effect(() => {
    const ids = (state.todos()().data ?? []).map((todo) => todo._id);
    const counts = subtaskCountsResource(ids);
    state.subtaskCounts.set(counts);
    refreshIfIdle(counts);
  });
}

/**
 * Revalidates a settled resource without racing an inflight fetch.
 *
 * refresh() aborts any inflight fetch and re-issues it; an unconditional
 * refresh on mount or on effect re-runs aborted still-valid requests
 * (net::ERR_ABORTED storms on week navigation) — including requests from
 * resources the fetch tracker does not see. A pending entry means a fetch
 * is starting or running (the read that surfaced it fired it), and the
 * fetch tracker reports the inflight state for tracked keys; only settled,
 * idle resources get the forced revalidation.
 *
 * @param target the resource to revalidate
 */
function refreshIfIdle(target: Resource<unknown>): void {
  if (target.peek().status === 'pending') return;
  if (isKeyFetching(target.key)) return;
  void target.refresh();
}

/**
 * Mounts the board view into a container.
 *
 * Wires the keyed resources (range todos, activities, subtask counts,
 * active ids), the drag-and-drop/keyboard bindings, starts
 * the changes bridge for live invalidation, and renders columns with keyed().
 *
 * @param boardContainer the element the board renders into
 * @param options optional range, reference date, timezone, and live-feed switch
 * @return dispose function tearing down the template, bindings, scope, bridge
 */
export function mount(boardContainer: HTMLElement, options: BoardViewOptions = {}): () => void {
  ensureObStyles();
  ensureBoardCardStyles();
  const scope = effectScope();
  let state: BoardState | undefined;
  let disposeTemplate: (() => void) | undefined;
  let disposeDnd: (() => void) | undefined;
  let stopTick: (() => void) | undefined;
  const tick = signal<number>(0);
  scope.run(() => {
    state = createBoardState(options);
    watchSubtaskCounts(state);
    stopTick = watchActiveTick(scope, state.activeIds, tick);
    disposeTemplate = mountTemplate(boardView(state, tick), boardContainer);
    disposeDnd = wireBoardDnd(boardContainer, {
      columns: state.columns,
      callbacks: {
        onDropOnDate: (todoId, context, date) =>
          state?.moveTodo(todoId, { kind: 'date', context, date }),
        onDropOnColumn: (todoId, context) => state?.moveTodo(todoId, { kind: 'column', context }),
      },
    });
  });

  if (state !== undefined) {
    refreshIfIdle(state.todos.peek());
    refreshIfIdle(state.activities.peek());
    refreshIfIdle(state.active);
  }

  const bridge: ChangesBridge | undefined =
    options.live === false ? undefined : startChangesBridge();

  return () => {
    bridge?.close();
    disposeTemplate?.();
    disposeDnd?.();
    stopTick?.();
    scope.dispose();
    boardContainer.replaceChildren();
  };
}

export type { BoardViewOptions };
