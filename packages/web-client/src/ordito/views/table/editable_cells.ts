/**
 * Editable table cells: inline title, scheduled-time and due-date editing.
 *
 * Mirrors components/todo_table_title_cell.tsx (title text plus the
 * scheduled-time prefix with its HH:mm editor) and
 * components/todo_table_editable_cells.tsx (DueDateCell): double-click
 * enters edit mode, Enter or blur saves, Escape cancels. Saves write
 * through the shared optimistic updateTodoMutation.
 */

import { computed, html, signal, type Signal, type TemplateResult } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { formatScheduledTimeForTimeZone, getSystemTimeZone } from '@eddo/core-shared';

import { updateTodoMutation } from '../../todo_resources';

/** Shared save guard state for one editing cell. */
interface EditState {
  readonly editing: Signal<boolean>;
  readonly draft: Signal<string>;
  readonly saving: Signal<boolean>;
}

/** Keydown bindings for an edit input. */
interface EditKeyBindings {
  readonly onkeydown: (event: KeyboardEvent) => void;
}

/** Class bindings toggling between display and edit mode. */
interface ModeClasses {
  readonly display: { (): string };
  readonly edit: { (): string };
}

/** The scheduled-time display metadata of one cell. */
interface ScheduledTimeDisplay {
  readonly time: string;
  readonly dayOffset: number;
  readonly timeZone: string;
}

/** One editable cell field: state plus its edit lifecycle and bindings. */
interface EditField {
  readonly state: EditState;
  /** Enters edit mode with a fresh draft. */
  start(): void;
  /** Leaves edit mode and restores the draft. */
  cancel(): void;
  /** A save function safe to call from blur and Enter. */
  readonly save: () => Promise<void>;
  /** Keydown bindings: Enter saves, Escape cancels. */
  readonly keys: EditKeyBindings;
}

/** Builds mode class bindings over stable base classes. */
function baseClasses(state: EditState, displayBase: string, editBase = 'table-edit'): ModeClasses {
  return {
    display: computed(() => (state.editing() ? `${displayBase} table-cell-hidden` : displayBase)),
    edit: computed(() => (state.editing() ? editBase : `${editBase} table-cell-hidden`)),
  };
}

/**
 * Saves a cell edit through the update mutation.
 *
 * @param todo the todo being edited
 * @param patch field patch to apply on top of the todo
 * @param state the cell's edit state (draft/saving)
 * @param changed whether the draft differs from the stored value
 * @return a save function safe to call from blur and Enter
 */
function createSave(
  todo: Todo,
  patch: (value: string) => Partial<Todo>,
  state: EditState,
  changed: (value: string) => boolean,
): () => Promise<void> {
  return async (): Promise<void> => {
    state.editing.set(false);
    const value = state.draft();
    if (state.saving() || !changed(value)) return;
    state.saving.set(true);
    try {
      await updateTodoMutation().run({ ...todo, ...patch(value) });
    } finally {
      state.saving.set(false);
    }
  };
}

/**
 * Creates one editable field bound to a todo field.
 *
 * @param todo the todo being edited
 * @param initial returns the stable initial draft value
 * @param patch field patch to apply on top of the todo
 * @param changed whether the draft differs from the stored value
 * @return the editable field with its state and bindings
 */
function createEditField(
  todo: Todo,
  initial: () => string,
  patch: (value: string) => Partial<Todo>,
  changed: (value: string) => boolean,
): EditField {
  const state: EditState = {
    editing: signal(false),
    draft: signal(initial()),
    saving: signal(false),
  };
  const cancel = (): void => {
    state.editing.set(false);
    state.draft.set(initial());
  };
  const save = createSave(todo, patch, state, changed);
  return {
    state,
    start: (): void => {
      state.draft.set(initial());
      state.editing.set(true);
    },
    cancel,
    save,
    keys: {
      onkeydown: (event: KeyboardEvent): void => {
        if (event.key === 'Enter') void save();
        if (event.key === 'Escape') cancel();
      },
    },
  };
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
 * @param startEdit opens the time editor
 * @return a span template, or the empty string
 */
function scheduledPrefix(
  scheduled: ScheduledTimeDisplay | undefined,
  startEdit: () => void,
): unknown {
  if (scheduled === undefined) return '';
  return html`<span
    class="table-scheduled-time"
    title=${`Scheduled in ${scheduled.timeZone}`}
    ondblclick=${(event: MouseEvent): void => {
      event.stopPropagation();
      startEdit();
    }}
  >
    ${scheduled.time}${dayOffsetSuffix(scheduled)}
  </span>`;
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

  return html`<span class=${titleClasses.display} ondblclick=${titleField.start}>
      ${scheduledPrefix(scheduled, timeField.start)} ${todo.title}
    </span>
    <input
      type="text"
      class=${titleClasses.edit}
      value=${titleField.state.draft}
      onblur=${() => void titleField.save()}
      onkeydown=${titleField.keys.onkeydown}
    />
    <input
      type="time"
      class=${timeClasses.edit}
      aria-label="Scheduled time"
      value=${timeField.state.draft}
      onblur=${() => void timeField.save()}
      onkeydown=${timeField.keys.onkeydown}
    />`;
}

/**
 * Editable due-date cell.
 *
 * @param todo the todo whose due date is edited
 * @return a template with display span and date input
 */
export function editableDueCell(todo: Todo): TemplateResult {
  const dueDate = (): string => todo.due.split('T')[0] ?? todo.due;
  const field = createEditField(
    todo,
    dueDate,
    (value) => ({ due: value }),
    (value) => value.trim() !== '' && value !== dueDate(),
  );
  const classes = baseClasses(field.state, 'table-cell cell-due');

  return html`<span
      class=${classes.display}
      style="color: var(--ob-primary); cursor: pointer;"
      title="Double-click to edit due date"
      ondblclick=${field.start}
    >
      ${dueDate()}
    </span>
    <input
      type="date"
      class=${classes.edit}
      value=${field.state.draft}
      onblur=${() => void field.save()}
      onkeydown=${field.keys.onkeydown}
    />`;
}
