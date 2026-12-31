/**
 * Due-date table cell with quick actions and double-click inline editing.
 */

import { html, type TemplateResult } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { openDueDatePopover, type DueDatePopoverHandle } from './due_date_popover';
import { baseClasses, createEditField, type EditField, type ModeClasses } from './editable_field';

/** Dependencies for the due-date editor input. */
interface DueDateInputDeps {
  readonly field: EditField;
  readonly classes: ModeClasses;
}

/** Renders the inline date editor. */
function dueDateInput(deps: DueDateInputDeps): TemplateResult {
  return html`<input
    type="date"
    data-testid="due-date-input"
    class=${deps.classes.edit}
    value=${deps.field.state.draft}
    onblur=${() => void deps.field.save()}
    onkeydown=${deps.field.keys.onkeydown}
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
  let anchor: Element | null = null;
  let quickActions: DueDatePopoverHandle | undefined;
  const closeQuickActions = (): void => quickActions?.close();
  const displayRef = (element: Element | null): (() => void) | void => {
    if (element === null) {
      closeQuickActions();
      return;
    }
    anchor = element.querySelector('.table-due-trigger');
    return closeQuickActions;
  };

  return html`<span
      class=${classes.display}
      style="color: var(--ob-primary); cursor: pointer;"
      title="Double-click to edit due date"
      ref=${displayRef}
      ondblclick=${(): void => {
        closeQuickActions();
        field.start();
      }}
    >
      <button
        type="button"
        class="table-due-trigger"
        data-testid="due-date-trigger"
        title="Change due date"
        onclick=${(): void => {
          if (anchor !== null) quickActions = openDueDatePopover(anchor, todo);
        }}
      >
        ${dueDate()}
      </button>
    </span>
    ${dueDateInput({ field, classes })}`;
}
