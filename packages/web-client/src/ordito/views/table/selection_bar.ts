/**
 * Selection UI for the ordito table: per-row checkboxes and the bulk
 * toolbar (complete / delete / clear) that appears while rows are
 * selected. Mirrors the grid-level selection API (toggleRow, selectAll,
 * clearSelection) with the shared row mutations.
 */

import { computed, html, signal, type TemplateResult } from '@orditojs/core';

import { ROW_ID_COLUMN } from './table_columns';

import type { Todo } from '@eddo/core-shared';

import {
  deleteTodoMutation,
  toggleCompletedMutation,
  updateTodoMutation,
} from '../../todo_resources';
import { deleteConfirmation } from './row_actions';
import type { GridRow } from './table_columns';
import type { TodoTableController } from './table_grid';

/** Reads a row's grid row id (source row index). */
export function rowIdOf(row: GridRow): number {
  return Number(row[ROW_ID_COLUMN]);
}

/** Collects the todos behind the current selection. */
export function selectedTodos(controller: TodoTableController): Todo[] {
  const todos: Todo[] = [];
  for (const rowId of controller.grid().selected.peek()) {
    const todo = controller.todoAt(rowId);
    if (todo !== undefined) todos.push(todo);
  }
  return todos;
}

/**
 * Per-row selection checkbox.
 *
 * @param controller the table controller
 * @param row the row to select
 * @return a checkbox-role button toggling the row selection
 */
export function selectionCell(controller: TodoTableController, row: GridRow): TemplateResult {
  const rowId = rowIdOf(row);
  const selected = computed(() => controller.grid().selected().has(rowId));
  const className = computed(() => (selected() ? 'table-select table-select--on' : 'table-select'));
  const checked = computed(() => String(selected()));
  return html`<button
    type="button"
    role="checkbox"
    class=${className}
    aria-checked=${checked}
    title="Select row"
    onclick=${() => controller.grid().toggleRow(rowId)}
  >
    ${selected}
  </button>`;
}

/** Applies a bulk due date to the incomplete selected todos.
 *
 * Mirrors components/bulk_due_date_popover.tsx: only incomplete todos
 * are updated and todos already carrying the date are skipped; writes go
 * through the shared optimistic updateTodoMutation.
 *
 * @param controller the table controller
 * @param due the new due date (yyyy-MM-dd)
 */
export function applyBulkDueDate(controller: TodoTableController, due: string): void {
  if (due === '') return;
  const mutation = updateTodoMutation();
  for (const todo of selectedTodos(controller)) {
    if (todo.completed === null && todo.due !== due) {
      void mutation.run({ ...todo, due });
    }
  }
}

/** Builds the bulk due-date control (date input + apply button). */
function bulkDueDateControl(controller: TodoTableController): TemplateResult {
  const draft = signal('');
  return html`<label class="table-toolbar-due-label">
      Due
      <input type="date" class="table-toolbar-due" value=${draft} />
    </label>
    <button
      type="button"
      class="table-toolbar-due-apply"
      title="Change due date for the selected todos"
      onclick=${(): void => applyBulkDueDate(controller, draft())}
    >
      Set due
    </button>`;
}

/**
 * Bulk toolbar shown while the selection is non-empty: bulk due date,
 * bulk complete, bulk delete (with confirmation), and clear selection.
 *
 * @param controller the table controller
 * @return a toolbar template, hidden while nothing is selected
 */
export function bulkToolbar(controller: TodoTableController): TemplateResult {
  const deleteOpen = signal(false);
  const count = computed(() => controller.grid().selected().size);
  const barClass = computed(() =>
    count() > 0 ? 'table-toolbar' : 'table-toolbar table-toolbar-hidden',
  );
  const label = computed(() => `${count()} selected`);

  const completeAll = (): void => {
    const mutation = toggleCompletedMutation();
    for (const todo of selectedTodos(controller)) {
      if (todo.completed === null) void mutation.run({ todo });
    }
  };
  const deleteAll = (): void => {
    const ids = selectedTodos(controller).map((todo) => todo._id);
    const mutation = deleteTodoMutation();
    for (const id of ids) void mutation.run(id);
    controller.grid().clearSelection();
    deleteOpen.set(false);
  };

  const confirm = deleteConfirmation('the selected todos', deleteOpen, deleteAll);

  return html`<div class=${barClass} role="toolbar">
    <span class="table-toolbar-count">${label}</span>
    ${bulkDueDateControl(controller)}
    <button type="button" class="table-toolbar-complete" onclick=${completeAll}>Complete</button>
    <button type="button" class="table-toolbar-delete" onclick=${() => deleteOpen.set(true)}>
      Delete
    </button>
    <button
      type="button"
      class="table-toolbar-clear"
      onclick=${() => controller.grid().clearSelection()}
    >
      Clear
    </button>
    ${confirm}
  </div>`;
}
