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

/** Builds mode class bindings over stable base classes. */
function baseClasses(state: EditState, displayBase: string, editBase = 'table-edit'): ModeClasses {
  return {
    display: computed(() => (state.editing() ? `${displayBase} table-cell-hidden` : displayBase)),
    edit: computed(() => (state.editing() ? editBase : `${editBase} table-cell-hidden`)),
  };
}

/** Creates the local edit state for a cell over a stable initial value. */
function createEditState(initial: string): EditState {
  return {
    editing: signal(false),
    draft: signal(initial),
    saving: signal(false),
  };
}

/** Class bindings toggling between display and edit mode. */
function modeClasses(state: EditState, displayBase: string): ModeClasses {
  return baseClasses(state, displayBase);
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

/** Keydown handler values for the edit input. */
function editKeys(save: () => Promise<void>, cancel: () => void): EditKeyBindings {
  return {
    onkeydown: (event: KeyboardEvent): void => {
      if (event.key === 'Enter') void save();
      if (event.key === 'Escape') cancel();
    },
  };
}

/** Options for {@link editableTitleCell}. */
export interface TitleCellOptions {
  /** Display timezone for the scheduled time; defaults to the system zone. */
  readonly timeZone?: string;
}

/** The scheduled-time display of a todo, or undefined when unscheduled. */
function formatScheduled(
  todo: Todo,
  timeZone: string,
): { time: string; dayOffset: number; timeZone: string } | undefined {
  if (todo.scheduledTime === null || todo.scheduledTime === undefined) return undefined;
  return formatScheduledTimeForTimeZone(
    todo.due,
    todo.scheduledTime,
    todo.scheduledTimeZone,
    timeZone,
  );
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
  const state = createEditState(todo.title);
  const timeState = createEditState('');
  const classes = modeClasses(state, 'table-cell cell-title');
  const timeClasses = modeClasses(timeState, 'table-cell cell-title-time');
  const scheduled = formatScheduled(todo, timeZone);

  const startEdit = (): void => {
    state.draft.set(todo.title);
    state.editing.set(true);
  };
  const cancel = (): void => {
    state.editing.set(false);
    state.draft.set(todo.title);
  };
  const startScheduledEdit = (): void => {
    timeState.draft.set(scheduled?.time ?? '');
    timeState.editing.set(true);
  };
  const cancelScheduled = (): void => {
    timeState.editing.set(false);
    timeState.draft.set('');
  };

  const save = createSave(
    todo,
    (value) => ({ title: value.trim() }),
    state,
    (value) => {
      const trimmed = value.trim();
      return trimmed !== '' && trimmed !== todo.title;
    },
  );
  const saveScheduled = createSave(
    todo,
    (value) => {
      const normalized = value.trim() === '' ? null : value;
      return { scheduledTime: normalized, scheduledTimeZone: normalized ? timeZone : null };
    },
    timeState,
    (value) => value.trim() !== (scheduled?.time ?? null),
  );

  const prefix = scheduled
    ? html`<span
        class="table-scheduled-time"
        title=${`Scheduled in ${scheduled.timeZone}`}
        ondblclick=${(event: MouseEvent): void => {
          event.stopPropagation();
          startScheduledEdit();
        }}
      >
        ${scheduled.time}${scheduled.dayOffset > 0 ? ' +1d' : scheduled.dayOffset < 0 ? ' -1d' : ''}
      </span>`
    : '';

  return html`<span class=${classes.display} ondblclick=${startEdit}>
      ${prefix} ${todo.title}
    </span>
    <input
      type="text"
      class=${classes.edit}
      value=${state.draft}
      onblur=${() => void save()}
      onkeydown=${editKeys(save, cancel).onkeydown}
    />
    <input
      type="time"
      class=${timeClasses.edit}
      aria-label="Scheduled time"
      value=${timeState.draft}
      onblur=${() => void saveScheduled()}
      onkeydown=${editKeys(saveScheduled, cancelScheduled).onkeydown}
    />`;
}

/**
 * Editable due-date cell.
 *
 * @param todo the todo whose due date is edited
 * @return a template with display span and date input
 */
export function editableDueCell(todo: Todo): TemplateResult {
  const state = createEditState(todo.due.split('T')[0] ?? todo.due);
  const classes = modeClasses(state, 'table-cell cell-due');
  const startEdit = (): void => {
    state.draft.set(todo.due.split('T')[0] ?? todo.due);
    state.editing.set(true);
  };
  const cancel = (): void => {
    state.editing.set(false);
    state.draft.set(todo.due.split('T')[0] ?? todo.due);
  };
  const save = createSave(
    todo,
    (value) => ({ due: value }),
    state,
    (value) => {
      return value.trim() !== '' && value !== todo.due.split('T')[0];
    },
  );

  return html`<span class=${classes.display} ondblclick=${startEdit}>
      ${todo.due.split('T')[0]}
    </span>
    <input
      type="date"
      class=${classes.edit}
      value=${state.draft}
      onblur=${() => void save()}
      onkeydown=${editKeys(save, cancel).onkeydown}
    />`;
}
