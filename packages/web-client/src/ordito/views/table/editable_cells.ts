/**
 * Editable table cells: inline title, scheduled-time and due-date editing.
 *
 * Mirrors components/todo_table_title_cell.tsx (title text plus the
 * scheduled-time prefix with its HH:mm editor) and
 * components/todo_table_editable_cells.tsx (DueDateCell): double-click
 * enters edit mode, Enter or blur saves, Escape cancels. Saves write
 * through the shared optimistic updateTodoMutation.
 */

import { html, type TemplateResult } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { formatScheduledTimeForTimeZone, getSystemTimeZone } from '@eddo/core-shared';

import { openFlyout } from '../flyout/flyout_state';
import { baseClasses, createEditField, type EditField, type ModeClasses } from './editable_field';
import type { SingleDoubleClickHandlers } from './single_double_click';
import { createSingleDoubleClick } from './single_double_click';

/** The scheduled-time display metadata of one cell. */
interface ScheduledTimeDisplay {
  readonly time: string;
  readonly dayOffset: number;
  readonly timeZone: string;
}

/** Options for {@link editableTitleCell}. */
export interface TitleCellOptions {
  /** Display timezone for the scheduled time; defaults to the system zone. */
  readonly timeZone?: string;
}

/** The scheduled-time display of a todo, or undefined when unscheduled. */
function formatScheduled(todo: Todo, timeZone: string): ScheduledTimeDisplay | undefined {
  if (todo.scheduledTime === null || todo.scheduledTime === undefined) return undefined;
  return formatScheduledTimeForTimeZone(
    todo.due,
    todo.scheduledTime,
    todo.scheduledTimeZone,
    timeZone,
  );
}

/** The day-offset suffix of a scheduled-time display (' +1d', ' -1d', ''). */
function dayOffsetSuffix(display: ScheduledTimeDisplay): string {
  if (display.dayOffset > 0) return ' +1d';
  return display.dayOffset < 0 ? ' -1d' : '';
}

/**
 * The scheduled-time prefix of the title cell, or empty when unscheduled.
 *
 * @param scheduled the display metadata, undefined when unscheduled
 * @param handlers single-click flyout and double-click time-editor bindings
 * @return a span template, or the empty string
 */
function scheduledPrefix(
  scheduled: ScheduledTimeDisplay | undefined,
  handlers: ReturnType<typeof createSingleDoubleClick>,
): unknown {
  if (scheduled === undefined) return '';
  return html`<span
    class="table-scheduled-time"
    title=${`Scheduled in ${scheduled.timeZone}`}
    onclick=${handlers.onclick}
    ondblclick=${handlers.ondblclick}
  >
    ${scheduled.time}${dayOffsetSuffix(scheduled)}
  </span>`;
}

/** Dependencies for the title button and its scheduled-time prefix. */
interface TitleDisplayDeps {
  readonly todo: Todo;
  readonly classes: ModeClasses;
  readonly scheduled: ScheduledTimeDisplay | undefined;
  readonly titleClick: SingleDoubleClickHandlers;
  readonly timeClick: SingleDoubleClickHandlers;
}

/** Renders the clickable title display without owning edit state. */
function titleDisplay(deps: TitleDisplayDeps): TemplateResult {
  const cancelClicks = (): void => {
    deps.titleClick.cancel();
    deps.timeClick.cancel();
  };
  return html`<button
    type="button"
    class=${deps.classes.display}
    data-testid="todo-title"
    ref=${(element: Element | null): (() => void) | void =>
      element === null ? cancelClicks() : cancelClicks}
    onclick=${deps.titleClick.onclick}
    ondblclick=${deps.titleClick.ondblclick}
  >
    ${scheduledPrefix(deps.scheduled, deps.timeClick)} ${deps.todo.title}
  </button>`;
}

/** Dependencies for the title and scheduled-time editor inputs. */
interface TitleInputsDeps {
  readonly titleField: EditField;
  readonly timeField: EditField;
  readonly titleClasses: ModeClasses;
  readonly timeClasses: ModeClasses;
}

/** Renders the two inline editor inputs. */
function titleInputs(deps: TitleInputsDeps): TemplateResult {
  return html`${html`<input
    type="text"
    data-testid="todo-title-input"
    class=${deps.titleClasses.edit}
    value=${deps.titleField.state.draft}
    onblur=${() => void deps.titleField.save()}
    onkeydown=${deps.titleField.keys.onkeydown}
  />`}${html`<input
    type="time"
    class=${deps.timeClasses.edit}
    aria-label="Scheduled time"
    value=${deps.timeField.state.draft}
    onblur=${() => void deps.timeField.save()}
    onkeydown=${deps.timeField.keys.onkeydown}
  />`}`;
}

/**
 * Editable title cell.
 *
 * Renders the scheduled-time prefix (when the todo carries one) next to
 * the title; double-clicking the prefix edits the HH:mm scheduled time
 * (saved as scheduledTime + scheduledTimeZone, mirroring the React
 * TitleCell), double-clicking the title edits the title.
 *
 * @param todo the todo whose title/scheduled time is edited
 * @param options optional display timezone; defaults to the system zone
 * @return a template with display span and edit inputs
 */
export function editableTitleCell(todo: Todo, options: TitleCellOptions = {}): TemplateResult {
  const timeZone = options.timeZone ?? getSystemTimeZone();
  const scheduled = formatScheduled(todo, timeZone);
  const titleField = createEditField(
    todo,
    () => todo.title,
    (value) => ({ title: value.trim() }),
    (value) => {
      const trimmed = value.trim();
      return trimmed !== '' && trimmed !== todo.title;
    },
  );
  const timeField = createEditField(
    todo,
    () => scheduled?.time ?? '',
    (value) => {
      const normalized = value.trim() === '' ? null : value;
      return { scheduledTime: normalized, scheduledTimeZone: normalized ? timeZone : null };
    },
    (value) => value.trim() !== (scheduled?.time ?? null),
  );
  const titleClasses = baseClasses(titleField.state, 'table-cell cell-title');
  const timeClasses = baseClasses(timeField.state, 'table-cell cell-title-time');
  const titleClick = createSingleDoubleClick(() => openFlyout(todo), titleField.start);
  const timeClick = createSingleDoubleClick(() => openFlyout(todo), timeField.start);
  return html`${titleDisplay({ todo, classes: titleClasses, scheduled, titleClick, timeClick })}${titleInputs(
    { titleField, timeField, titleClasses, timeClasses },
  )}`;
}

export { editableDueCell } from './due_date_cell';
