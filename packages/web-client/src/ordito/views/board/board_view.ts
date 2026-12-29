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
  type Computed,
  type Resource,
  type TemplateResult,
} from '@orditojs/core';
import { ClockIcon } from '@orditojs/icons';

import { type Todo } from '@eddo/core-shared';

import { startChangesBridge, type ChangesBridge } from '../../changes_bridge';
import { fetchTrackerVersion, isKeyFetching } from '../../fetch_tracker';
import { ensureObStyles } from '../ob_styles';
import { type BoardEntry, type MergedColumn, type MergedDateGroup } from './board_activity_merge';
import { todoCard } from './board_card';
import { subtaskCountsResource, type SubtaskCount } from './board_children';
import { wireBoardDnd } from './board_dnd';
import { boardErrorBanner } from './board_error_banner';
import { createBoardState, type BoardState, type BoardViewOptions } from './board_state';

/** Sums the todo count of one column across its date groups. */
function columnCount(column: MergedColumn): number {
  return column.groups.reduce((total, group) => total + group.entries.length, 0);
}

/** Stable card identity; completion state participates so cards re-render. */
function cardKey(entry: BoardEntry): string {
  return entry.kind === 'activity'
    ? `${entry.todo._id}:activity:${entry.activity?.from ?? ''}`
    : `${entry.todo._id}:${entry.todo.completed === null ? 'open' : 'done'}`;
}

/** Builds one card with its reactive active-timer and subtask state. */
function cardRenderer(state: BoardState): (entry: BoardEntry) => TemplateResult {
  return (entry: BoardEntry): TemplateResult =>
    todoCard(entry.todo, {
      isActive: computed(() => state.activeIds().has(entry.todo._id)),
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
function entryRenderer(state: BoardState): (entry: BoardEntry) => TemplateResult {
  const cards = cardRenderer(state);
  return (entry: BoardEntry): TemplateResult =>
    entry.kind === 'activity' ? activityRow(entry) : cards(entry);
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
): (group: MergedDateGroup) => TemplateResult {
  return (group: MergedDateGroup): TemplateResult => {
    const current = liveDateGroup(state, context, group);
    const entries = computed<BoardEntry[]>(() => current().entries);
    const duration = computed(() => current().duration);
    return html`<div class="ob-board__date-group" data-date=${group.date} data-context=${context}>
      <h4 class="ob-board__date">
        ${group.date} <span class="ob-board__duration">${duration}</span>
      </h4>
      ${keyed(entries, { key: cardKey }, entryRenderer(state))}
    </div>`;
  };
}

/** Builds one context column: header with duration, drop zone, date groups. */
function columnRenderer(state: BoardState): (column: MergedColumn) => TemplateResult {
  return (column: MergedColumn): TemplateResult => {
    // keyed() keeps an item's template across data updates, so header values
    // must be reactive bindings, not static interpolations.
    const current = computed(
      () => state.columns().find((entry) => entry.context === column.context) ?? column,
    );
    const groups = computed(() => current().groups);
    const count = computed(() => columnCount(current()));
    const duration = computed(() => current().duration);
    return html` <section class="ob-board__column" data-context=${column.context}>
      <header class="ob-board__column-header">
        <h3 class="ob-board__context-name">${column.context}</h3>
        <span class="ob-board__column-count">${count}</span>
        <span class="ob-board__duration">${duration}</span>
      </header>
      ${keyed(groups, { key: (group) => group.date }, dateGroupRenderer(state, column.context))}
    </section>`;
  };
}

/** Builds the data URL behind the download-json link (React parity). */
function downloadHref(todos: Todo[]): string {
  return 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(todos, null, 2));
}

/**
 * Computes the empty-state notice text for a rendered board.
 *
 * Distinguishes the three no-column cases: a failed first load, an in-flight
 * (or still-to-start) fetch, and a genuinely empty range. Reactivity spans
 * the board computeds, the todos resource state, and the fetch tracker.
 *
 * @param state the board state
 * @return computed notice text; empty string while columns render
 */
function emptyNoticeText(state: BoardState): Computed<string> {
  return computed<string>(() => {
    if (state.columns().length > 0) return '';
    const todos = state.todos()();
    // Track the inflight-fetch kernel signal so the notice flips with fetches.
    void fetchTrackerVersion();
    const todosKey = state.todos.peek().key;
    if (todos.error !== undefined && todos.data === undefined) {
      return 'Could not load todos for this range.';
    }
    if (todos.data === undefined || isKeyFetching(todosKey)) return 'Loading todos…';
    return 'No todos in this range.';
  });
}

/** Builds the board template: banner, columns, empty notice, download link. */
function boardView(state: BoardState): TemplateResult {
  const isEmpty = computed(() => state.columns().length === 0);
  const emptyText = emptyNoticeText(state);
  const href = computed(() => downloadHref(state.todos()().data ?? []));
  return html`<div class="ob-board">
    ${boardErrorBanner(state.errors.error, state.errors.dismiss)}
    <div class="ob-board__columns">
      ${keyed(state.columns, { key: (column) => column.context }, columnRenderer(state))}
      <p class="ob-board__empty" data-testid="board-empty" hidden=${computed(() => !isEmpty())}>
        ${emptyText}
      </p>
    </div>
    <a class="ob-board__download" download="todos.json" href=${href}>download json</a>
  </div>`;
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
  const scope = effectScope();
  let state: BoardState | undefined;
  let disposeTemplate: (() => void) | undefined;
  let disposeDnd: (() => void) | undefined;
  scope.run(() => {
    state = createBoardState(options);
    watchSubtaskCounts(state);
    disposeTemplate = mountTemplate(boardView(state), boardContainer);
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
    scope.dispose();
    boardContainer.replaceChildren();
  };
}

export type { BoardViewOptions };
