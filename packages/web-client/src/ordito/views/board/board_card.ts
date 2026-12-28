/**
 * Todo card template for the ordito board view.
 *
 * One card per todo: completion toggle, title, tag badges, a subtask count
 * indicator (popover trigger), a time-tracking start/stop button driven by the
 * board's active-ids computed, and HTML5 drag bindings for board moves.
 * keyed() keeps a card's template across data updates, so every value that
 * can change (timer state, subtask counts) renders through reactive bindings.
 */

import { type Computed, computed, html, type TemplateResult } from '@orditojs/core';
import { CheckIcon, ClockIcon } from '@orditojs/icons';
import { badge } from '@orditojs/ui-components';

import { type Todo } from '@eddo/core-shared';

import { EMPTY_SUBTASK_COUNT, type SubtaskCount } from './board_children';

/** Dependencies a card needs from the board view. */
export interface TodoCardDeps {
  /** Whether this todo's time tracker is running (reactive). */
  readonly isActive: Computed<boolean>;
  /** Subtask counts for this todo; undefined or total 0 hides the indicator. */
  readonly subtaskCount: Computed<SubtaskCount | undefined>;
  /** Toggles completion through the board's mutation. */
  readonly onToggle: (todo: Todo) => void;
  /** Starts or stops the todo's time tracker. */
  readonly onToggleTracking: (todo: Todo) => void;
  /** Opens the subtasks popover anchored on the indicator button. */
  readonly onShowSubtasks: (todo: Todo, anchor: Element) => void;
  /** Registers the card as the dragged item. */
  readonly onDragStart: (todo: Todo) => void;
  /** Clears the dragged item after drag end or drop. */
  readonly onDragEnd: () => void;
}

/** Builds the subtask count indicator (hidden while the todo has no children). */
function subtaskIndicator(todo: Todo, deps: TodoCardDeps): TemplateResult {
  const label = computed(() => {
    const subtasks = deps.subtaskCount() ?? EMPTY_SUBTASK_COUNT;
    return `${subtasks.completed}/${subtasks.total}`;
  });
  const title = computed(() => {
    const subtasks = deps.subtaskCount() ?? EMPTY_SUBTASK_COUNT;
    return `${subtasks.completed} of ${subtasks.total} subtasks completed`;
  });
  return html`<button
    type="button"
    class="ob-card__subtasks"
    hidden=${computed(() => (deps.subtaskCount()?.total ?? 0) === 0)}
    title=${title}
    onclick=${(event: Event) => deps.onShowSubtasks(todo, event.currentTarget as Element)}
  >
    ${label}
  </button>`;
}

/** Builds the time-tracking start/stop button with its reactive state. */
function timerButton(todo: Todo, deps: TodoCardDeps): TemplateResult {
  const active = deps.isActive;
  return html`<button
    type="button"
    class="ob-card__timer-button"
    data-active=${computed(() => String(active()))}
    aria-label=${computed(() =>
      active()
        ? `Stop time tracking for "${todo.title}"`
        : `Start time tracking for "${todo.title}"`,
    )}
    title=${computed(() => (active() ? 'Stop time tracking' : 'Start time tracking'))}
    onclick=${() => deps.onToggleTracking(todo)}
  >
    ${ClockIcon({ size: '1em', title: 'Time tracker' })}
  </button>`;
}

/**
 * Renders one todo card.
 *
 * @param todo the todo to render
 * @param deps reactive card state and the board's handlers
 * @return the card template
 */
export function todoCard(todo: Todo, deps: TodoCardDeps): TemplateResult {
  const completed = todo.completed !== null;
  const timerHidden = computed(() => !deps.isActive());
  const ariaLabel = completed ? `Mark "${todo.title}" incomplete` : `Mark "${todo.title}" complete`;
  return html` <li
    class=${`ob-card${completed ? ' ob-card--done' : ''}`}
    data-todo-id=${todo._id}
    data-completed=${String(completed)}
    draggable="true"
    ondragstart=${() => deps.onDragStart(todo)}
    ondragend=${() => deps.onDragEnd()}
  >
    <button
      type="button"
      role="checkbox"
      aria-checked=${String(completed)}
      aria-label=${ariaLabel}
      class="ob-card__toggle"
      onclick=${() => deps.onToggle(todo)}
    >
      ${CheckIcon({ size: '1em', title: completed ? 'Completed' : 'Not completed' })}
    </button>
    <span class="ob-card__title">${todo.title}</span>
    ${subtaskIndicator(todo, deps)}
    ${todo.tags.map((tag) => badge({ tone: 'neutral', children: tag }))} ${timerButton(todo, deps)}
    <span class="ob-card__timer" hidden=${timerHidden} aria-hidden="true"></span>
  </li>`;
}
