/**
 * Ordito board view: a Kanban layout of todos grouped by GTD context.
 *
 * Reads the keyed todo resources from src/ordito/todo_resources (date-range
 * todos, contexts, active tracker ids), groups them with the pure helpers
 * in board_columns.ts, and renders columns, date groups, and cards with
 * keyed(). Completion toggles run the optimistic toggleCompletedMutation;
 * the changes bridge revalidates every cached resource on server events.
 */

import {
  computed,
  effectScope,
  html,
  keyed,
  mount as mountTemplate,
  signal,
  type Computed,
  type Resource,
  type ResourceState,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { button } from '@orditojs/ui-components';

import { type Todo } from '@eddo/core-shared';

import { startChangesBridge, type ChangesBridge } from '../../changes_bridge';
import {
  activeTodoIdsResource,
  contextsResource,
  todosInRange,
  toggleCompletedMutation,
} from '../../todo_resources';

import { todoCard } from './board_card';
import {
  buildBoardColumns,
  shiftRange,
  weekRange,
  type BoardColumn,
  type BoardDateGroup,
  type CompletionStatus,
  type DateRange,
} from './board_columns';

/** Options for {@link mount}. */
export interface BoardViewOptions {
  /** Initial query range; defaults to the week containing `now`. */
  range?: DateRange;
  /** Reference date for the default range calculation. */
  now?: Date;
  /** Connect the live changes feed; disable in tests without a server. */
  live?: boolean;
}

/** Reactive state and actions shared by every part of the board template. */
interface BoardState {
  readonly range: Signal<DateRange>;
  readonly todos: Signal<Resource<Todo[]>>;
  readonly contexts: Resource<string[]>;
  readonly active: Resource<string[]>;
  readonly status: Signal<CompletionStatus>;
  readonly selectedContexts: Signal<string[]>;
  readonly columns: Computed<BoardColumn[]>;
  readonly activeIds: Computed<ReadonlySet<string>>;
  setRange(next: DateRange): void;
  shiftWeeks(weeks: number): void;
  toggleContext(context: string): void;
  toggleCompleted(todo: Todo): void;
}

/** Completion statuses offered in the header filter. */
const STATUS_OPTIONS: ReadonlyArray<{ value: CompletionStatus; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'incomplete', label: 'Open' },
  { value: 'completed', label: 'Done' },
];

/** Creates the board's signals, computeds, and actions. */
function createBoardState(options: BoardViewOptions): BoardState {
  const initialRange = options.range ?? weekRange(options.now ?? new Date());
  const range = signal<DateRange>(initialRange);
  const todos = signal<Resource<Todo[]>>(todosInRange(initialRange.start, initialRange.end));
  const contexts = contextsResource();
  const active = activeTodoIdsResource();
  const status = signal<CompletionStatus>('all');
  const selectedContexts = signal<string[]>([]);
  const toggle = toggleCompletedMutation();

  const todosState = computed<ResourceState<Todo[]>>(() => todos()());
  const activeIds = computed<ReadonlySet<string>>(() => new Set(active().data ?? []));
  const columns = computed<BoardColumn[]>(() =>
    buildBoardColumns(todosState().data ?? [], {
      contexts: selectedContexts(),
      tags: [],
      status: status(),
    }),
  );

  const setRange = (next: DateRange): void => {
    todos.set(todosInRange(next.start, next.end));
    range.set(next);
    void todos.peek().refresh();
  };

  return {
    range,
    todos,
    contexts,
    active,
    status,
    selectedContexts,
    columns,
    activeIds,
    setRange,
    shiftWeeks: (weeks: number): void => setRange(shiftRange(range.peek(), weeks)),
    toggleContext: (context: string): void =>
      selectedContexts.update((current) =>
        current.includes(context)
          ? current.filter((entry) => entry !== context)
          : [...current, context],
      ),
    toggleCompleted: (todo: Todo): void => {
      void toggle
        .run({ todo })
        .catch((error: unknown) => console.error('board: completion toggle failed', error));
    },
  };
}

/** Builds one status filter button with a reactive pressed state. */
function statusButton(
  state: BoardState,
  option: { value: CompletionStatus; label: string },
): TemplateResult {
  const pressed = computed(() => String(state.status() === option.value));
  return html`<button
    type="button"
    class="ob-status-button"
    data-status=${option.value}
    aria-pressed=${pressed}
    onclick=${() => state.status.set(option.value)}
  >
    ${option.label}
  </button>`;
}

/** Builds the context filter chips from the contexts resource. */
function contextFilters(state: BoardState): TemplateResult {
  const contextNames = computed<string[]>(() => state.contexts().data ?? []);
  return html`<div class="ob-context-filters">
    ${keyed(contextNames, { key: (context) => context }, (context) => {
      const pressed = computed(() => String(state.selectedContexts().includes(context)));
      return html`<button
        type="button"
        class="ob-context-filter"
        data-context=${context}
        aria-pressed=${pressed}
        onclick=${() => state.toggleContext(context)}
      >
        ${context}
      </button>`;
    })}
  </div>`;
}

/** Builds the board header: range navigation and status/context filters. */
function boardHeader(state: BoardState): TemplateResult {
  const label = computed(() => `${state.range().start} → ${state.range().end}`);
  return html`<header class="ob-board__header">
    <div class="ob-board__range">
      ${button({ variant: 'ghost', onclick: () => state.shiftWeeks(-1), children: '‹' })}
      <span class="ob-board__range-label">${label}</span>
      ${button({ variant: 'ghost', onclick: () => state.shiftWeeks(1), children: '›' })}
      ${button({ variant: 'secondary', onclick: () => state.setRange(weekRange(new Date())), children: 'Today' })}
    </div>
    <div class="ob-board__status-filters">
      ${STATUS_OPTIONS.map((option) => statusButton(state, option))}
    </div>
    ${contextFilters(state)}
  </header>`;
}

/** Sums the todo count of one column across its date groups. */
function columnCount(column: BoardColumn): number {
  return column.groups.reduce((total, group) => total + group.todos.length, 0);
}

/** Stable card identity; completion state participates so cards re-render. */
function cardKey(todo: Todo): string {
  return `${todo._id}:${todo.completed === null ? 'open' : 'done'}`;
}

/** Builds one card with its reactive active-timer state. */
function cardRenderer(state: BoardState): (todo: Todo) => TemplateResult {
  return (todo: Todo): TemplateResult =>
    todoCard(todo, {
      isActive: computed(() => state.activeIds().has(todo._id)),
      onToggle: state.toggleCompleted,
    });
}

/** Builds one date group: a date header plus keyed cards. */
function dateGroupRenderer(
  state: BoardState,
  context: string,
): (group: BoardDateGroup) => TemplateResult {
  return (group: BoardDateGroup): TemplateResult => {
    const todos = computed<Todo[]>(() => {
      const column = state.columns().find((entry) => entry.context === context);
      return column?.groups.find((entry) => entry.date === group.date)?.todos ?? [];
    });
    return html`<div class="ob-board__date-group" data-date=${group.date}>
      <h4 class="ob-board__date">${group.date}</h4>
      ${keyed(todos, { key: cardKey }, cardRenderer(state))}
    </div>`;
  };
}

/** Builds one context column: a header plus keyed date groups. */
function columnRenderer(state: BoardState): (column: BoardColumn) => TemplateResult {
  return (column: BoardColumn): TemplateResult => {
    const groups = computed<BoardDateGroup[]>(() => {
      const current = state.columns().find((entry) => entry.context === column.context);
      return current?.groups ?? [];
    });
    return html` <section class="ob-board__column" data-context=${column.context}>
      <header class="ob-board__column-header">
        <h3 class="ob-board__context-name">${column.context}</h3>
        <span class="ob-board__column-count">${columnCount(column)}</span>
      </header>
      ${keyed(groups, { key: (group) => group.date }, dateGroupRenderer(state, column.context))}
    </section>`;
  };
}

/** Builds the full board template: header, columns, empty notice. */
function boardView(state: BoardState): TemplateResult {
  const isEmpty = computed(() => state.columns().length === 0);
  return html`<div class="ob-board">
    ${boardHeader(state)}
    <div class="ob-board__columns">
      ${keyed(state.columns, { key: (column) => column.context }, columnRenderer(state))}
      <p class="ob-board__empty" hidden=${computed(() => !isEmpty())}>No todos in this range.</p>
    </div>
  </div>`;
}

/**
 * Mounts the board view into a container.
 *
 * Wires the keyed resources (range todos, contexts, active ids), starts the
 * changes bridge for live invalidation, and renders columns with keyed().
 *
 * @param boardContainer the element the board renders into
 * @param options optional range, reference date, and live-feed switch
 * @return dispose function tearing down the template, scope, and bridge
 */
export function mount(boardContainer: HTMLElement, options: BoardViewOptions = {}): () => void {
  const scope = effectScope();
  const state = createBoardState(options);
  let disposeTemplate: (() => void) | undefined;
  scope.run(() => {
    disposeTemplate = mountTemplate(boardView(state), boardContainer);
  });

  void state.todos.peek().refresh();
  void state.contexts.refresh();
  void state.active.refresh();

  const bridge: ChangesBridge | undefined =
    options.live === false ? undefined : startChangesBridge();

  return () => {
    bridge?.close();
    disposeTemplate?.();
    scope.dispose();
    boardContainer.replaceChildren();
  };
}
