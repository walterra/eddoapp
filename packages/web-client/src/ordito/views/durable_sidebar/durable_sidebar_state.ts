/**
 * Open/closed visibility state for the ordito durable assistant sidebar.
 *
 * Port of the former React assistant visibility hook
 * (since deleted): visibility starts closed, and the mount bridge
 * (durable_sidebar.ts) closes the sidebar when the authenticated account
 * changes. The React hook persisted the open flag in the user profile
 * (`assistantSidebarOpen`); this port starts closed every time and does
 * not persist across reloads.
 *
 * Opening or closing the sidebar never touches activity-log or sandbox
 * visibility preferences; the state is module-local.
 */

import { computed, signal, type Computed, type Signal } from '@orditojs/core';

/** Reactive visibility surface for the durable sidebar. */
export interface DurableSidebarVisibility {
  /** Reactive open flag (false by default). */
  readonly open: Signal<boolean>;
  /** Reactive view of {@link DurableSidebarVisibility.open}. */
  readonly isOpen: Computed<boolean>;
  /** Sets the open flag. */
  setOpen(open: boolean): void;
  /** Flips the open flag. */
  toggle(): void;
  /** Closes the sidebar. */
  close(): void;
}

/**
 * Creates one independent visibility instance; tests create their own.
 *
 * @return the reactive visibility surface
 */
export function createDurableSidebarVisibility(): DurableSidebarVisibility {
  const open = signal<boolean>(false);
  return {
    open,
    isOpen: computed<boolean>(() => open()),
    setOpen: (next: boolean): void => open.set(next),
    toggle: (): void => open.set(!open.peek()),
    close: (): void => open.set(false),
  };
}

/** The module-level visibility singleton shared by the host toggle and the mount. */
export const durableSidebar = createDurableSidebarVisibility();
