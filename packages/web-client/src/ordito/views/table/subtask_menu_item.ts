/**
 * Row-menu entry for creating a subtask through the shared add-todo form.
 */

import type { DropdownItem } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import { openTodoFormPopover } from '../todo_form/todo_form_popover';

/** Dependencies for the Create subtask menu entry. */
export interface SubtaskMenuItemDeps {
  readonly todo: Todo;
  /** Resolves the row-actions trigger after the dropdown closes. */
  readonly anchor: () => Element;
  readonly timeZone?: string;
  readonly onClose: () => void;
}

/**
 * Builds the Create subtask entry.
 *
 * @param deps todo, anchor and popover lifecycle dependencies
 * @return dropdown item that opens the fixed-parent add-todo form
 */
export function subtaskMenuItem(deps: SubtaskMenuItemDeps): DropdownItem {
  return {
    label: 'Create subtask',
    onselect: (): void => {
      deps.onClose();
      const anchor = deps.anchor();
      // Open after the dropdown's click has finished dismissing its overlay;
      // otherwise the outside-click handler can dismiss the new form at once.
      queueMicrotask(() => {
        openTodoFormPopover({
          anchor,
          parentTodo: { _id: deps.todo._id, context: deps.todo.context },
          ...(deps.timeZone !== undefined ? { timeZone: deps.timeZone } : {}),
        });
      });
    },
  };
}
