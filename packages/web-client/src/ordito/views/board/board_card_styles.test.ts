/**
 * Tests for idempotent board card stylesheet injection.
 */
import { afterEach, describe, expect, it } from 'vitest';

import {
  BOARD_CARD_STYLE_ID,
  boardCardStyles,
  ensureBoardCardStyles,
  hasBoardCardStyles,
} from './board_card_styles';

afterEach(() => {
  document.getElementById(BOARD_CARD_STYLE_ID)?.remove();
});

describe('ensureBoardCardStyles', () => {
  it('injects the card stylesheet into head', () => {
    const before = document.head.childElementCount;
    ensureBoardCardStyles();

    const style = document.getElementById(BOARD_CARD_STYLE_ID);
    expect(style).not.toBeNull();
    expect(document.head.childElementCount).toBe(before + 1);
    expect(style?.textContent).toBe(boardCardStyles);
  });

  it('covers every board card region class the card template emits', () => {
    for (const selector of [
      '.ob-card',
      '.ob-card__body',
      '.ob-card__headline',
      '.ob-card__tags',
      '.ob-card__actions',
    ]) {
      expect(boardCardStyles).toContain(selector);
    }
  });

  it('never duplicates the style tag', () => {
    ensureBoardCardStyles();
    ensureBoardCardStyles();
    ensureBoardCardStyles();

    expect(document.querySelectorAll(`#${BOARD_CARD_STYLE_ID}`).length).toBe(1);
    expect(hasBoardCardStyles()).toBe(true);
  });
});
