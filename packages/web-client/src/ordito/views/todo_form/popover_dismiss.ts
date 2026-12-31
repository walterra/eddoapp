/**
 * click and Escape dismissal for anchored popovers, mirroring the React
 * `usePopoverDismiss` (`src/components/add_todo_popover_form.ts`):
 * a document `mousedown` outside the popover closes it, and Escape closes
 * it from anywhere.
 *
 * Superseded for the todo form: `@orditojs/core` 0.11.0's `overlay()` (and
 * `@orditojs/ui-components`' `popover()`) ship built-in outside-click and
 * Escape dismissal, which `todo_form_popover.ts` uses. This module stays
 * for callers that still attach dismissal listeners manually.
 */

/** Handle returned by {@link attachPopoverDismiss}. */
export interface PopoverDismissHandle {
  /** Detach the document listeners; idempotent. */
  detach(): void;
}

/**
 * Dismisses on any mousedown outside `element` and on any Escape keydown.
 *
 * @param element the popover's root element; clicks inside never dismiss
 * @param onDismiss close callback, invoked once per dismiss gesture
 * @return handle whose detach() removes both listeners
 */
export function attachPopoverDismiss(
  element: Element,
  onDismiss: () => void,
): PopoverDismissHandle {
  const isOutside = (target: EventTarget | null): boolean =>
    target instanceof Node && !element.contains(target);

  const onMouseDown = (event: MouseEvent): void => {
    if (isOutside(event.target)) onDismiss();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') onDismiss();
  };

  document.addEventListener('mousedown', onMouseDown);
  document.addEventListener('keydown', onKeyDown);

  let detached = false;
  return {
    detach(): void {
      if (detached) return;
      detached = true;
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    },
  };
}
