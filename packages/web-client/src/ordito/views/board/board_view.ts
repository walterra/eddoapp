/**
 * Ordito board view: a Kanban layout of todos grouped by GTD context.
 *
 * State lives in board_state.ts (keyed resources, merged columns, actions);
 * this module renders the template: header, columns, date groups, cards, and
 * the empty notice, with drag-and-drop wiring on the columns and groups.
 * Mutations: optimistic completion toggle, time-tracking start/stop, and
 * context/due-date moves (ordito has no DnD primitive — walterra/ordito#92).
 * The changes bridge revalidates every cached resource on server events.
 */

import {
  computed,
  effect,
  effectScope,
  html,
  keyed,
  mount as mountTemplate,
  type Computed,
  type TemplateResult,
} from '@orditojs/core';
import { ClockIcon } from '@orditojs/icons';

import { type Todo } from '@eddo/core-shared';

import { startChangesBridge, type ChangesBridge } from '../../changes_bridge';
import { type BoardEntry, type MergedColumn, type MergedDateGroup } from './board_activity_merge';
import { todoCard } from './board_card';
import { subtaskCountsResource, type SubtaskCount } from './board_children';
import { type CompletionStatus } from './board_columns';
import { boardHeader, type BoardHeaderDeps } from './board_header';
import { createBoardState, type BoardState, type BoardViewOptions } from './board_state';
import { type TimeRangePeriod } from './time_range';

/** Completion statuses offered in the header filter. */
const STATUS_OPTIONS: ReadonlyArray<{ value: CompletionStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'incomplete', label: 'Open' },
  { value: 'completed', label: 'Done' },
];

/** Builds the header's reactive dependency bundle from board state. */
function headerDeps(state: BoardState): BoardHeaderDeps {
  return {
    rangeLabel: computed(() => state.rangeLabel()),
    canShift: computed(() => state.canShift()),
    onShift: state.shift,
    onToday: state.today,
    selectedPeriod: computed<TimeRangePeriod>(() => state.selection().type),
    onSelectPeriod: state.selectPeriod,
    onApplyCustom: state.applyCustom,
    statusOptions: STATUS_OPTIONS,
    status: computed<CompletionStatus>(() => state.status()),
    onSelectStatus: (status: CompletionStatus) => state.status.set(status),
    contexts: computed<string[]>(() => state.contexts().data ?? []),
    selectedContexts: computed<string[]>(() => state.selectedContexts()),
    onToggleContext: state.toggleContext,
    tags: computed<string[]>(() => state.tags().data ?? []),
    selectedTags: computed<string[]>(() => state.selectedTags()),
    onToggleTag: state.toggleTag,
  };
}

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
      onDragStart: (todo: Todo) => state.drag.beginDrag(todo._id),
      onDragEnd: () => state.drag.endDrag(),
    });
}

/** Builds the activity-only row for a tracked todo absent from its group. */
function activityRow(entry: BoardEntry): TemplateResult {
  return html`<li
    class="ob-card ob-card--activity"
    data-todo-id=${entry.todo._id}
    data-completed=${String(entry.todo.completed !== null)}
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
    return html`<div
      class="ob-board__date-group"
      data-date=${group.date}
      data-context=${context}
      ondragover=${(event: Event) => {
        event.preventDefault();
        (event.currentTarget as HTMLElement).classList.add('ob-board__drop-target');
      }}
      ondragleave=${(event: Event) =>
        (event.currentTarget as HTMLElement).classList.remove('ob-board__drop-target')}
      ondrop=${(event: Event) => {
        event.preventDefault();
        (event.currentTarget as HTMLElement).classList.remove('ob-board__drop-target');
        state.drag.dropOnDate(context, group.date);
      }}
    >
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
      <header
        class="ob-board__column-header"
        ondragover=${(event: Event) => event.preventDefault()}
        ondrop=${(event: Event) => {
          event.preventDefault();
          state.drag.dropOnColumn(column.context);
        }}
      >
        <h3 class="ob-board__context-name">${column.context}</h3>
        <span class="ob-board__column-count">${count}</span>
        <span class="ob-board__duration">${duration}</span>
      </header>
      ${keyed(groups, { key: (group) => group.date }, dateGroupRenderer(state, column.context))}
    </section>`;
  };
}

/** Builds the full board template: header, columns, empty notice. */
function boardView(state: BoardState): TemplateResult {
  const isEmpty = computed(() => state.columns().length === 0);
  return html`<div class="ob-board">
    ${boardHeader(headerDeps(state))}
    <div class="ob-board__columns">
      ${keyed(state.columns, { key: (column) => column.context }, columnRenderer(state))}
      <p class="ob-board__empty" hidden=${computed(() => !isEmpty())}>No todos in this range.</p>
    </div>
  </div>`;
}

/** Keeps the subtask-count resource in step with the visible todos. */
function watchSubtaskCounts(state: BoardState): void {
  effect(() => {
    const ids = (state.todos()().data ?? []).map((todo) => todo._id);
    const counts = subtaskCountsResource(ids);
    state.subtaskCounts.set(counts);
    void counts.refresh();
  });
}

/**
 * Mounts the board view into a container.
 *
 * Wires the keyed resources (range todos, activities, subtask counts,
 * contexts, tags, active ids), starts the changes bridge for live
 * invalidation, and renders columns with keyed().
 *
 * @param boardContainer the element the board renders into
 * @param options optional range, reference date, timezone, and live-feed switch
 * @return dispose function tearing down the template, scope, and bridge
 */
export function mount(boardContainer: HTMLElement, options: BoardViewOptions = {}): () => void {
  const scope = effectScope();
  let state: BoardState | undefined;
  let disposeTemplate: (() => void) | undefined;
  scope.run(() => {
    state = createBoardState(options);
    watchSubtaskCounts(state);
    disposeTemplate = mountTemplate(boardView(state), boardContainer);
  });

  void state?.todos.peek().refresh();
  void state?.activities.peek().refresh();
  void state?.contexts.refresh();
  void state?.tags.refresh();
  void state?.active.refresh();

  const bridge: ChangesBridge | undefined =
    options.live === false ? undefined : startChangesBridge();

  return () => {
    bridge?.close();
    disposeTemplate?.();
    scope.dispose();
    boardContainer.replaceChildren();
  };
}

export type { BoardViewOptions };
