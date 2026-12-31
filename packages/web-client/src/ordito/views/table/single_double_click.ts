/**
 * React-compatible single-click/double-click disambiguation for table cells.
 *
 * A single click opens the todo flyout after a short delay; a double click
 * cancels that delayed action and starts the inline editor. The click is
 * stopped at the cell boundary so a scheduled-time prefix does not also
 * trigger the title button's handlers.
 */

/** Event bindings and cancellation for one clickable display element. */
export interface SingleDoubleClickHandlers {
  /** Handles one click and schedules the single-click action. */
  readonly onclick: (event: MouseEvent) => void;
  /** Cancels the pending single-click action and runs the double-click action. */
  readonly ondblclick: (event: MouseEvent) => void;
  /** Cancels a pending single-click action during template disposal. */
  readonly cancel: () => void;
}

/**
 * Creates handlers for a single-click action and a double-click action.
 *
 * @param onSingleClick action after the click delay
 * @param onDoubleClick action to run instead of the single-click action
 * @param delayMs delay before the single-click action; defaults to 200ms
 * @return event bindings plus a disposal-safe cancellation function
 */
export function createSingleDoubleClick(
  onSingleClick: () => void,
  onDoubleClick: () => void,
  delayMs = 200,
): SingleDoubleClickHandlers {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    onclick: (event: MouseEvent): void => {
      event.stopPropagation();
      cancel();
      timer = setTimeout(() => {
        timer = undefined;
        onSingleClick();
      }, delayMs);
    },
    ondblclick: (event: MouseEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      cancel();
      onDoubleClick();
    },
    cancel,
  };
}
