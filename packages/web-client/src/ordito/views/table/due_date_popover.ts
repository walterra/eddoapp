/**
 * Due-date quick actions for the ordito table.
 *
 * The React table opens a small portalled menu from the due-date button.
 * Ordito uses the same anchored-overlay primitive, with Today, Tomorrow and
 * Next Monday actions that persist immediately through the shared mutation.
 */

import { html, type OverlayResult, type TemplateResult } from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import { updateTodoMutation } from '../../todo_resources';

/** A live due-date quick-action overlay. */
export interface DueDatePopoverHandle {
  /** Dismisses the overlay; safe to call more than once. */
  close(): void;
  /** Whether the overlay is still mounted. */
  readonly open: boolean;
}

/** One quick-action date choice. */
interface DueDateQuickAction {
  readonly label: string;
  readonly date: Date;
}

/** Formats a local calendar date as the API's YYYY-MM-DD due value. */
function formatDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Returns a copy of a date shifted by whole calendar days. */
function addDays(date: Date, days: number): Date {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + days);
  return shifted;
}

/** Returns the next Monday, excluding today when today is Monday. */
function nextMonday(date: Date): Date {
  const days = (8 - date.getDay()) % 7 || 7;
  return addDays(date, days);
}

/** Builds the three React-compatible quick actions from the current day. */
function quickActions(): readonly DueDateQuickAction[] {
  const today = new Date();
  return [
    { label: 'Today', date: today },
    { label: 'Tomorrow', date: addDays(today, 1) },
    { label: 'Next Monday', date: nextMonday(today) },
  ];
}

/** Formats the short date shown beside a quick-action label. */
function shortDate(date: Date): string {
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** Builds the portalled quick-action menu. */
function quickActionMenu(todo: Todo, close: () => void): TemplateResult {
  return html`<div class="table-due-quick-actions" data-testid="due-date-quick-actions">
    ${quickActions().map(
      (action) =>
        html`<button
          type="button"
          class="oc-dropdown__item table-due-quick-action"
          data-testid="due-date-quick-action"
          onclick=${(): void => {
            close();
            void updateTodoMutation().run({ ...todo, due: formatDateOnly(action.date) });
          }}
        >
          <span>${action.label}</span>
          <span class="table-due-quick-action__date">${shortDate(action.date)}</span>
        </button>`,
    )}
  </div>`;
}

/**
 * Opens due-date quick actions anchored to a table cell button.
 *
 * @param anchor due-date trigger element
 * @param todo todo whose due date the actions update
 * @return handle for dismissing the overlay
 */
export function openDueDatePopover(anchor: Element, todo: Todo): DueDatePopoverHandle {
  let overlay: OverlayResult | undefined;
  const close = (): void => {
    const current = overlay;
    if (current === undefined || current.disposed) return;
    overlay = undefined;
    current.dispose();
  };
  const created = popover({
    anchor,
    content: quickActionMenu(todo, close),
    class: 'table-due-popover',
    placement: 'bottom-start',
    dismissOnOutsideClick: true,
    dismissOnEscape: true,
    onDismiss: close,
  });
  overlay = created;
  (created.element as HTMLElement).style.zIndex = 'var(--oc-z-dropdown, 1010)';
  return {
    close,
    get open(): boolean {
      return overlay !== undefined && !overlay.disposed;
    },
  };
}
