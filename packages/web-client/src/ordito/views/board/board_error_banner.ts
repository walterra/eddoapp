/**
 * Error banner for the ordito board view.
 *
 * Renders the board's latest mutation failure (todo_resources errors, time
 * tracking, moves) as a dismissible role="alert" notice, mirroring the
 * React board's DatabaseErrorMessage / per-card ErrorDisplay surfaces.
 * Hidden while the error store holds no error.
 */

import { computed, html, type Signal, type TemplateResult } from '@orditojs/core';

import { type BoardErrorInfo } from './board_errors';

/**
 * Builds the error banner template.
 *
 * @param error reactive error slot from the board's error store
 * @param onDismiss clears the reported error
 * @return the banner template
 */
export function boardErrorBanner(
  error: Signal<BoardErrorInfo | null>,
  onDismiss: () => void,
): TemplateResult {
  const message = computed(() => error()?.message ?? '');
  return html`<div class="ob-board__error" role="alert" hidden=${computed(() => error() === null)}>
    <span class="ob-board__error-message">${message}</span>
    <button
      type="button"
      class="ob-board__error-dismiss"
      aria-label="Dismiss error"
      onclick=${onDismiss}
    >
      ×
    </button>
  </div>`;
}
