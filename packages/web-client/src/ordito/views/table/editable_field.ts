/**
 * Shared state and save lifecycle for ordito table inline-edit fields.
 */

import { computed, signal, type Signal } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { updateTodoMutation } from '../../todo_resources';

/** Shared save guard state for one editing cell. */
export interface EditState {
  readonly editing: Signal<boolean>;
  readonly draft: Signal<string>;
  readonly saving: Signal<boolean>;
}

/** Keydown bindings for an edit input. */
export interface EditKeyBindings {
  readonly onkeydown: (event: KeyboardEvent) => void;
}

/** Class bindings toggling between display and edit mode. */
export interface ModeClasses {
  readonly display: { (): string };
  readonly edit: { (): string };
}

/** One editable cell field: state plus its edit lifecycle and bindings. */
export interface EditField {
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

/**
 * Builds mode class bindings over stable base classes.
 *
 * @param state editable field state
 * @param displayBase class when the display is visible
 * @param editBase class when the editor is visible
 * @return reactive display and editor class bindings
 */
export function baseClasses(
  state: EditState,
  displayBase: string,
  editBase = 'table-edit',
): ModeClasses {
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
export function createEditField(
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
