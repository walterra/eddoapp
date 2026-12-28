/**
 * Todo card template for the ordito board view.
 *
 * One card per todo: completion toggle, title, tag badges, and an
 * active-timer indicator driven by the board's active-ids computed.
 */

import { type Computed, computed, html, type TemplateResult } from '@orditojs/core';
import { CheckIcon, ClockIcon } from '@orditojs/icons';
import { badge } from '@orditojs/ui-components';

import { type Todo } from '@eddo/core-shared';

/** Dependencies a card needs from the board view. */
export interface TodoCardDeps {
  /** Whether this todo's time tracker is running (reactive). */
  readonly isActive: Computed<boolean>;
  /** Toggles completion through the board's mutation. */
  readonly onToggle: (todo: Todo) => void;
}

/**
 * Renders one todo card.
 *
 * @param todo the todo to render
 * @param deps reactive active-timer state and the completion handler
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
    ${todo.tags.map((tag) => badge({ tone: 'neutral', children: tag }))}
    <span class="ob-card__timer" hidden=${timerHidden}>
      ${ClockIcon({ size: '1em', title: 'Time tracker running' })}
    </span>
  </li>`;
}
