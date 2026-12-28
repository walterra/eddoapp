/**
 * Todo card template for the ordito board view.
 *
 * One card per todo: completion toggle, title, tag badges, a subtask count
 * indicator (popover trigger), an external-link button (todos carrying a
 * link), and a time-tracking start/stop button driven by the board's
 * active-ids computed. Drag/keyboard moves are wired imperatively by
 * `wireBoardDnd` (the card becomes draggable and focusable there).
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

/** Builds the external-link button for todos carrying a link (React parity). */
function linkButton(todo: Todo): TemplateResult {
  return html`<a
    class="ob-card__link"
    href=${todo.link}
    target="_blank"
    rel="noreferrer"
    aria-label=${`Open link for "${todo.title}"`}
    title="Open link"
    >↗</a
  >`;
}

/**
 * Keeps grab keys out of the card's inner controls.
 *
 * The draggable primitive's keyboard handler listens on the card itself
 * (walterra/ordito#106), so Enter/Space pressed on an inner button would
 * bubble up and start a keyboard grab after the button click. This guard
 * (registered before the primitive's listener) stops those keys at the card
 * for child-originated events only.
 *
 * @param event the keydown event
 */
function guardChildKeys(event: Event): void {
  const key = (event as KeyboardEvent).key;
  if (event.target !== event.currentTarget && (key === ' ' || key === 'Enter')) {
    event.stopImmediatePropagation();
  }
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
    onkeydown=${guardChildKeys}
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
    ${todo.tags.map((tag) => badge({ tone: 'neutral', children: tag }))}
    ${todo.link ? linkButton(todo) : ''} ${timerButton(todo, deps)}
    <span class="ob-card__timer" hidden=${timerHidden} aria-hidden="true"></span>
  </li>`;
}
