/**
 * Layout stylesheet for board card internals.
 *
 * The shared `ob_styles.ts` sheet renders `.ob-card` as one flat flex row,
 * which lets tag chips shrink the title to zero width on long titles. The
 * board view restructures each card into three regions (toggle, body,
 * actions): this sheet defines the body regions so the title keeps the full
 * column width, tags wrap below it, and the timer controls stay pinned at
 * the card's end. Injected once, keyed by element id (the ob_styles.ts
 * pattern).
 */

/** Id of the injected <style> element; the idempotency key. */
export const BOARD_CARD_STYLE_ID = 'ordito-board-card-styles';

/** Card body regions: column body, headline row, wrapping tags, action cluster. */
const BOARD_CARD_CSS = `
.ob-card { align-items: flex-start; }
.ob-card__body { display: flex; flex: 1; min-width: 0; flex-direction: column; gap: 4px; }
.ob-card__headline { display: flex; min-width: 0; align-items: center; gap: 6px; }
.ob-card__scheduled-time { color: var(--ob-primary); font-family: monospace; font-size: 0.7rem; white-space: nowrap; }
.ob-card__tags { display: flex; min-width: 0; flex-wrap: wrap; gap: 4px; }
.ob-card__tags:empty { display: none; }
.ob-card__actions { display: flex; flex-shrink: 0; align-items: center; gap: 6px; margin-left: auto; }
`;

/** The board card stylesheet as a string. */
export const boardCardStyles = BOARD_CARD_CSS;

/** Whether the board card stylesheet is currently present in the document head. */
export function hasBoardCardStyles(): boolean {
  return document.getElementById(BOARD_CARD_STYLE_ID) !== null;
}

/**
 * Injects the board card stylesheet into <head> once.
 * Calling it again is a no-op while the tag is present.
 */
export function ensureBoardCardStyles(): void {
  if (hasBoardCardStyles()) return;
  const style = document.createElement('style');
  style.id = BOARD_CARD_STYLE_ID;
  style.textContent = boardCardStyles;
  document.head.append(style);
}
