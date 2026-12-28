/**
 * Board error store for the ordito board view.
 *
 * Mirrors the React board's error surfaces: per-card mutation failures show a
 * dismissible "Failed to update todo" notice (todo_list_element.tsx), and
 * board-level failures render a DatabaseErrorMessage banner
 * (todo_board.tsx). The board keeps one reactive error slot; every mutation
 * failure (completion toggle, time tracking, drag/keyboard moves) reports
 * through it and the banner renders the latest message until dismissed.
 */

import { signal, type Signal } from '@orditojs/core';

/** The reported error: a ready-to-display message. */
export interface BoardErrorInfo {
  /** Human-readable message shown in the banner. */
  readonly message: string;
}

/** Reactive error slot with report/dismiss actions. */
export interface BoardErrorStore {
  /** The latest reported error, or null when nothing is (or was) reported. */
  readonly error: Signal<BoardErrorInfo | null>;
  /** Reports an operation failure, replacing any earlier error. */
  report(operation: string, error: unknown): void;
  /** Clears the reported error. */
  dismiss(): void;
}

/**
 * Formats an unknown thrown value as a display message.
 *
 * @param error the thrown value
 * @return the error's message, or a fallback for non-Error values
 */
export function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return 'Unknown error';
}

/**
 * Creates the board's error store.
 *
 * @return the reactive error slot with its report/dismiss actions
 */
export function createBoardErrorStore(): BoardErrorStore {
  const error = signal<BoardErrorInfo | null>(null);
  return {
    error,
    report: (operation: string, error_: unknown): void => {
      error.set({ message: `${operation}: ${formatErrorMessage(error_)}` });
    },
    dismiss: (): void => {
      error.set(null);
    },
  };
}
