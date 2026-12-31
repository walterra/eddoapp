/**
 * Row actions for the ordito table: completion toggle, copy-ID button,
 * time-tracking toggle, delete confirmation, and the row actions menu.
 *
 * Mirrors components/todo_table_columns.tsx (StatusCell),
 * components/copy_id_button.tsx and
 * components/todo_table_row_actions_menu.tsx, wired to the shared
 * optimistic mutations from ../../todo_resources.
 */

import { computed, html, signal, type Signal, type TemplateResult } from '@orditojs/core';
import { dropdown, modal, type DropdownItem } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import {
  deleteTodoMutation,
  toggleCompletedMutation,
  updateTodoMutation,
} from '../../todo_resources';
import { subtaskMenuItem } from './subtask_menu_item';
import { hasRunningTracker } from './table_columns';

/**
 * Row icon SVG body markup, in lucide path form.
 *
 * The status checkbox, copy button and copy feedback previously used
 * Unicode glyphs (U+2610/U+2611, U+2398) that render as tofu boxes in the
 * app font; these stroked SVGs replace them and inherit `currentColor`,
 * so the ob_styles.ts palette colors still apply.
 */
const ROW_ICON_BODIES = {
  check: '<path d="M20 6 9 17l-5-5"></path>',
  copy:
    '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect>' +
    '<path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path>',
  square: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"></rect>',
  squareCheck:
    '<path d="m9 12 2 2 4-4"></path>' +
    '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"></rect>',
} as const;

/** The icon names the row widgets render. */
export type RowIconName = keyof typeof ROW_ICON_BODIES;

/**
 * Builds a row icon as a nested TemplateResult (the app_shell/icons.ts
 * pattern: parse the markup through a <template> element).
 *
 * @param name icon to render
 * @return template result whose fragment carries the parsed <svg>
 */
export function rowIconTemplate(name: RowIconName): TemplateResult {
  const template = document.createElement('template');
  template.innerHTML =
    '<svg stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true" height="1em" ' +
    `width="1em" xmlns="http://www.w3.org/2000/svg">${ROW_ICON_BODIES[name]}</svg>`;
  const first = template.content.firstElementChild;
  if (first === null) throw new Error(`row-actions: icon "${name}" failed to parse`);
  const fragment = document.createDocumentFragment();
  fragment.append(first);
  return { fragment, dispose: (): void => undefined };
}

/**
 * Copies text to the clipboard with an execCommand fallback.
 *
 * @param text text to copy
 * @return whether the copy succeeded
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the legacy path.
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    const success = document.execCommand('copy');
    document.body.removeChild(textarea);
    return success;
  } catch {
    return false;
  }
}

/**
 * Builds the updated active map for a time-tracking toggle.
 *
 * @param todo the todo whose tracker toggles
 * @return the new active map (start entry added, or running entry closed)
 */
export function buildToggledActive(todo: Todo): Record<string, string | null> {
  const active: Record<string, string | null> = { ...todo.active };
  if (!hasRunningTracker(todo)) {
    active[new Date().toISOString()] = null;
    return active;
  }
  for (const [start, end] of Object.entries(active)) {
    if (end === null) {
      active[start] = new Date().toISOString();
      return active;
    }
  }
  return active;
}

/**
 * Toggles time tracking for a todo through the update mutation.
 *
 * @param todo the todo to start or stop tracking on
 * @return the server-confirmed todo
 */
export function toggleTimeTracking(todo: Todo): Promise<Todo> {
  return updateTodoMutation().run({ ...todo, active: buildToggledActive(todo) });
}

/**
 * Completion toggle button (the status column's checkbox).
 *
 * @param todo the todo to complete/uncomplete
 * @return a button template wired to toggleCompletedMutation
 */
export function completionToggleButton(todo: Todo): TemplateResult {
  const toggle = toggleCompletedMutation();
  const pending = computed(() => toggle.pending());
  const className = computed(() =>
    [
      'table-complete',
      pending() ? 'table-complete--pending' : '',
      todo.completed !== null ? 'table-complete--done' : '',
    ]
      .filter(Boolean)
      .join(' '),
  );
  const label = todo.completed !== null ? 'Mark incomplete' : 'Mark complete';
  return html`<button
    type="button"
    class=${className}
    title=${label}
    aria-pressed=${todo.completed !== null ? 'true' : 'false'}
    disabled=${pending}
    onclick=${() => void toggle.run({ todo })}
  >
    ${rowIconTemplate(todo.completed !== null ? 'squareCheck' : 'square')}
  </button>`;
}

/**
 * Copy-ID button with brief copied feedback.
 *
 * @param todoId the todo id to copy
 * @return a button template
 */
export function copyIdButton(todoId: string): TemplateResult {
  const copied = signal(false);
  const handleCopy = (): void => {
    void copyToClipboard(todoId).then((success) => {
      if (!success) return;
      copied.set(true);
      setTimeout(() => copied.set(false), 1500);
    });
  };
  return html`<button type="button" class="table-copy" title="Copy ID" onclick=${handleCopy}>
    <span hidden=${computed(() => copied())}>${rowIconTemplate('copy')}</span
    ><span hidden=${computed(() => !copied())}>${rowIconTemplate('check')}</span>
  </button>`;
}

/**
 * Delete confirmation dialog.
 *
 * @param todoTitle title (or label) shown in the dialog body
 * @param open caller-owned visibility signal
 * @param onConfirm invoked after confirming
 * @return a modal template (invisible while closed)
 */
export function deleteConfirmation(
  todoTitle: string,
  open: Signal<boolean>,
  onConfirm: () => void,
): TemplateResult {
  // modal() disposes its portal children on close. Reading `open` makes this
  // computed produce a fresh body for every opening instead of reusing a
  // disposed TemplateResult on the second confirmation.
  const body = computed(() => {
    if (!open()) return '';
    return html`<div class="table-delete-body">
      <p>Delete <strong>${todoTitle}</strong>? This cannot be undone.</p>
      <div class="table-delete-actions">
        <button type="button" onclick=${() => open.set(false)}>Cancel</button>
        <button type="button" class="table-delete-confirm" onclick=${onConfirm}>Delete</button>
      </div>
    </div>`;
  });
  return modal({
    open,
    onClose: () => open.set(false),
    title: 'Delete todo',
    class: 'table-modal',
    children: body,
  });
}

/** Options for {@link rowActionsMenu}. */
export interface RowActionsMenuOptions {
  /** The todo the menu acts on. */
  readonly todo: Todo;
  /** Opens the host's edit view; the item is hidden when absent. */
  readonly onEdit?: (todo: Todo) => void;
  /** Opens the host's dependency graph for the todo; hidden when absent. */
  readonly onShowDependencies?: (todo: Todo) => void;
  /** Display timezone for the fixed-parent add-todo form. */
  readonly timeZone?: string;
}

/** Menu-entry wiring shared by every row actions item. */
interface MenuCallbacks {
  /** Closes the menu after an entry is chosen. */
  readonly onClose: () => void;
  /** Opens the delete confirmation. */
  readonly onRequestDelete: () => void;
  /** Host edit callback; the item is omitted when absent. */
  readonly onEdit?: (todo: Todo) => void;
  /** Host drilldown callback; the item is omitted when absent. */
  readonly onShowDependencies?: (todo: Todo) => void;
  /** Builds the fixed-parent add-todo entry. */
  readonly onCreateSubtask: () => DropdownItem;
}

/**
 * Builds the menu entries for the row actions menu.
 *
 * @param todo the todo the menu acts on
 * @param callbacks close/delete wiring plus the optional host callbacks
 * @return the dropdown items in display order
 */
function buildMenuItems(todo: Todo, callbacks: MenuCallbacks): DropdownItem[] {
  const { onClose, onRequestDelete, onEdit, onShowDependencies, onCreateSubtask } = callbacks;
  const items: DropdownItem[] = [];
  if (onEdit) {
    items.push({
      label: 'Edit todo',
      onselect: () => {
        onClose();
        onEdit(todo);
      },
    });
  }
  items.push(onCreateSubtask());
  items.push(
    {
      label: 'Copy ID',
      onselect: () => {
        onClose();
        void copyToClipboard(todo._id);
      },
    },
    {
      label: hasRunningTracker(todo) ? 'Stop time tracking' : 'Start time tracking',
      onselect: () => {
        onClose();
        void toggleTimeTracking(todo);
      },
    },
  );
  if (onShowDependencies) {
    items.push({
      label: 'Show dependencies',
      onselect: () => {
        onClose();
        onShowDependencies(todo);
      },
    });
  }
  items.push({
    label: 'Delete todo',
    onselect: () => {
      onClose();
      onRequestDelete();
    },
  });
  return items;
}

/**
 * Row actions menu: edit, copy ID, time tracking, dependencies, delete.
 *
 * @param options todo plus optional edit and dependencies callbacks
 * @return a template with the trigger and its overlays
 */
export function rowActionsMenu(options: RowActionsMenuOptions): TemplateResult {
  const { todo } = options;
  const open = signal(false);
  const deleteOpen = signal(false);
  const triggerTemplate = html`<button
    type="button"
    class="oc-dropdown__trigger"
    aria-label="Row actions"
    aria-haspopup="menu"
    aria-expanded=${computed(() => String(open()))}
    data-testid="row-actions"
    onclick=${() => open.update((value) => !value)}
  >
    ⋮
  </button>`;
  const trigger = triggerTemplate.fragment.querySelector('.oc-dropdown__trigger');
  if (trigger === null) throw new Error('Row actions trigger could not be created.');
  const items = buildMenuItems(todo, {
    onClose: () => open.set(false),
    onRequestDelete: () => deleteOpen.set(true),
    onCreateSubtask: () =>
      subtaskMenuItem({
        todo,
        anchor: () => trigger,
        onClose: () => open.set(false),
        ...(options.timeZone !== undefined ? { timeZone: options.timeZone } : {}),
      }),
    ...(options.onEdit !== undefined ? { onEdit: options.onEdit } : {}),
    ...(options.onShowDependencies !== undefined
      ? { onShowDependencies: options.onShowDependencies }
      : {}),
  });

  const menu = dropdown({
    open,
    onClose: () => open.set(false),
    anchor: trigger,
    items,
    class: 'table-row-menu table-dropdown',
  });
  const confirm = deleteConfirmation(todo.title, deleteOpen, () => {
    deleteOpen.set(false);
    void deleteTodoMutation().run(todo._id);
  });
  return html`<span class="table-actions-cell">${triggerTemplate}${menu}${confirm}</span>`;
}
