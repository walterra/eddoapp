/**
 * Todo card template for the ordito board view.
 *
 * One card per todo, laid out in three regions like React's TodoListElement:
 * the completion toggle, a column body (title row with the subtask count
 * indicator, tag badges wrapping below), and an action cluster (external-link
 * button for todos carrying a link, time-tracking start/stop button, live
 * duration readout) driven by the board's active-ids computed. Drag/keyboard
 * moves are wired imperatively by
 * `wireBoardDnd` (the card becomes draggable and focusable there).
 * keyed() keeps a card's template across data updates, so every value that
 * can change (timer state, subtask counts) renders through reactive bindings.
 */

import { type Computed, computed, html, signal, type TemplateResult } from '@orditojs/core';
import { CheckIcon } from '@orditojs/icons';
import { badge } from '@orditojs/ui-components';

import {
  formatScheduledTimeForTimeZone,
  getActiveDuration,
  getFormattedDuration,
  type Todo,
} from '@eddo/core-shared';

import { EMPTY_SUBTASK_COUNT, type SubtaskCount } from './board_children';

/** Dependencies a card needs from the board view. */
export interface TodoCardDeps {
  /** Whether this todo's time tracker is running (reactive). */
  readonly isActive: Computed<boolean>;
  /** Whether any card on the board has a running tracker (reactive). */
  readonly timeTrackingActive: Computed<boolean>;
  /** Display timezone for the scheduled-time badge. */
  readonly timeZone: string;
  /** The todo's live time-tracking map (reactive; the frozen card prop goes stale). */
  readonly liveActive: Computed<Todo['active']>;
  /** Board-wide tick signal driving the live duration readout (reactive). */
  readonly tick: () => number;
  /** The card's date-group date (YYYY-MM-DD); scopes the duration readout. */
  readonly activeDate: string;
  /** Subtask counts for this todo; undefined or total 0 hides the indicator. */
  readonly subtaskCount: Computed<SubtaskCount | undefined>;
  /** Toggles completion through the board's mutation. */
  readonly onToggle: (todo: Todo) => void;
  /** Starts or stops the todo's time tracker; resolves after persistence. */
  readonly onToggleTracking: (todo: Todo) => Promise<void> | void;
  /** Opens the subtasks popover anchored on the indicator button. */
  readonly onShowSubtasks: (todo: Todo, anchor: Element) => void;
}

/**
 * Builds a play-circle icon template for an idle time tracker (React parity).
 *
 * @return the icon template; fresh per call so cards never share nodes
 */
function playIcon(): TemplateResult {
  return html`<svg viewBox="0 0 24 24" style="width: 1.3em; height: 1.3em" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2" />
    <path d="M10 8.5l5.5 3.5-5.5 3.5z" fill="currentColor" />
  </svg>`;
}

/**
 * Builds a pause-circle icon template for a running time tracker.
 *
 * @return the icon template; fresh per call so cards never share nodes
 */
function pauseIcon(): TemplateResult {
  return html`<svg viewBox="0 0 24 24" style="width: 1.3em; height: 1.3em" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2" />
    <rect x="9" y="8" width="2.4" height="8" fill="currentColor" />
    <rect x="12.6" y="8" width="2.4" height="8" fill="currentColor" />
  </svg>`;
}

/** Maximum visible tag chips on a card; the rest collapse into a "+N" chip. */
const TAG_CHIP_LIMIT = 3;

/** Builds the card tag chips, capping visible tags with a "+N" overflow chip. */
function tagChips(tags: readonly string[]): TemplateResult[] {
  const visible = tags
    .slice(0, TAG_CHIP_LIMIT)
    .map((tag) => badge({ tone: 'neutral', children: tag }));
  const overflow =
    tags.length > TAG_CHIP_LIMIT
      ? [badge({ tone: 'neutral', children: `+${tags.length - TAG_CHIP_LIMIT}` })]
      : [];
  return [...visible, ...overflow];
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

/** Builds the timezone-converted scheduled-time badge, if one is set. */
function scheduledBadge(todo: Todo, deps: TodoCardDeps): TemplateResult | string {
  if (todo.scheduledTime === null || todo.scheduledTime === undefined) return '';
  const display = formatScheduledTimeForTimeZone(
    todo.due,
    todo.scheduledTime,
    todo.scheduledTimeZone ?? null,
    deps.timeZone,
  );
  const offset = display.dayOffset === 0 ? '' : display.dayOffset > 0 ? ' +1d' : ' -1d';
  return html`<span class="ob-card__scheduled-time" title=${`Scheduled in ${display.timeZone}`}
    >${display.time}${offset}</span
  >`;
}

/** Builds the time-tracking start/stop button with its reactive state. */
function timerButton(todo: Todo, deps: TodoCardDeps): TemplateResult {
  const active = deps.isActive;
  const pending = signal(false);
  const toggle = (): void => {
    if (pending()) return;
    pending.set(true);
    void Promise.resolve(deps.onToggleTracking(todo)).then(
      () => pending.set(false),
      () => pending.set(false),
    );
  };
  return html`${computed<TemplateResult[]>(() => {
    // React hides the trigger on every other card while any timer runs.
    // Return no template in that state rather than merely hiding a button:
    // the control must be absent from the accessibility tree and test locators.
    if (deps.timeTrackingActive() && !active()) return [];
    const running = active();
    return [
      html`<button
        type="button"
        class="ob-card__timer-button"
        data-testid=${running ? 'pause-button' : 'play-button'}
        data-active=${String(running)}
        aria-label=${
          running
            ? `Stop time tracking for "${todo.title}"`
            : `Start time tracking for "${todo.title}"`
        }
        title=${running ? 'Stop time tracking' : 'Start time tracking'}
        disabled=${pending}
        onclick=${toggle}
      >
        ${running ? pauseIcon() : playIcon()}
      </button>`,
    ];
  })}`;
}

/**
 * Builds the live duration readout for a running tracker.
 *
 * Ticks with the board-wide counter; counts only tracker entries started on
 * the card's date group, mirroring React's TodoListElement active-duration
 * display. Empty text hides the span.
 */
function timerReadout(deps: TodoCardDeps): TemplateResult {
  const text = computed<string>(() => {
    if (!deps.isActive()) return '';
    void deps.tick();
    const duration = getActiveDuration(deps.liveActive(), deps.activeDate);
    return duration > 0 ? getFormattedDuration(duration) : '';
  });
  return html`<span class="ob-card__timer" hidden=${computed(() => text() === '')}>${text}</span>`;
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

import { flyout } from '../flyout/flyout_state';

/**
 * Renders one todo card.
 *
 * The completion control is a `role="checkbox"` button, not a native
 * `<input type="checkbox">`: ordito's `html` bindings cannot set the
 * `checked` property reactively.
 *
 * @param todo the todo to render
 * @param deps reactive card state and the board's handlers
 * @return the card template
 */
export function todoCard(todo: Todo, deps: TodoCardDeps): TemplateResult {
  const completed = todo.completed !== null;
  const ariaLabel = completed ? `Mark "${todo.title}" incomplete` : `Mark "${todo.title}" complete`;
  return html` <li
    class=${`ob-card${completed ? ' ob-card--done' : ''}`}
    data-testid="todo-card"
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
    <div class="ob-card__body">
      <div class="ob-card__headline">
        <button
          type="button"
          class="ob-card__title"
          data-testid="todo-card-title"
          aria-label=${`Open "${todo.title}"`}
          onclick=${() => flyout.openTodo(todo)}
        >
          ${scheduledBadge(todo, deps)} ${todo.title}
        </button>
        ${subtaskIndicator(todo, deps)}
      </div>
      <div class="ob-card__tags">${tagChips(todo.tags)}</div>
    </div>
    <div class="ob-card__actions">
      ${todo.link ? linkButton(todo) : ''} ${timerButton(todo, deps)} ${timerReadout(deps)}
    </div>
  </li>`;
}
