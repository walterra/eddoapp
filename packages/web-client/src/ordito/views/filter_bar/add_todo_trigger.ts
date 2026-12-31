/**
 * Add-todo trigger for the ordito filter bar.
 *
 * React parity: AddTodoPopover's trigger (src/components/add_todo_popover.tsx).
 * The button opens the shared ordito add-todo form popover anchored to the
 * button itself via openTodoFormPopover from ../todo_form. The popover
 * opener is injectable so tests can assert the call without a portal.
 */

import { html, type TemplateResult } from '@orditojs/core';

import {
  openTodoFormPopover,
  type TodoFormPopoverHandle,
  type TodoFormPopoverOptions,
} from '../todo_form/todo_form_popover';

/** Injectable dependencies for the trigger. */
export interface AddTodoTriggerDeps {
  /** Popover opener; defaults to the shared todo_form opener. */
  readonly openPopover?: (options: TodoFormPopoverOptions) => TodoFormPopoverHandle;
  /** IANA timezone for the form's date defaults. */
  readonly timeZone?: () => string;
}

/**
 * Builds the "+ Add todo" trigger button.
 *
 * @param deps popover opener and timezone supplier
 * @return the trigger button template
 */
export function addTodoTrigger(deps: AddTodoTriggerDeps = {}): TemplateResult {
  const openPopover = deps.openPopover ?? openTodoFormPopover;
  return html`<button
    type="button"
    class="ob-add-todo"
    data-testid="add-todo"
    aria-label="Add todo"
    onclick=${(event: Event) =>
      openPopover({
        anchor: event.currentTarget as Element,
        timeZone: deps.timeZone?.(),
      })}
  >
    + Add todo
  </button>`;
}
