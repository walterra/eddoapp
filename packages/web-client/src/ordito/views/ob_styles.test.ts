/**
 * Tests for idempotent ob-* view stylesheet injection.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { ensureObStyles, hasObStyles, OB_STYLE_ID, obStyles } from './ob_styles';

afterEach(() => {
  document.getElementById(OB_STYLE_ID)?.remove();
});

describe('ensureObStyles', () => {
  it('injects the view stylesheet into head', () => {
    const before = document.head.childElementCount;
    ensureObStyles();

    const style = document.getElementById(OB_STYLE_ID);
    expect(style).not.toBeNull();
    expect(document.head.childElementCount).toBe(before + 1);
    expect(style?.textContent).toBe(obStyles);
  });

  it('covers every surface family the views emit', () => {
    for (const selector of [
      '.ob-filter-bar',
      '.ob-board',
      '.ob-card',
      '.ob-subtasks-popover',
      '.todo-table',
      '.table-row',
      '.dark',
    ]) {
      expect(obStyles).toContain(selector);
    }
  });

  it('never duplicates the style tag', () => {
    ensureObStyles();
    ensureObStyles();
    ensureObStyles();

    expect(document.querySelectorAll(`#${OB_STYLE_ID}`)).toHaveLength(1);
  });

  it('re-injects after the tag is removed', () => {
    ensureObStyles();
    document.getElementById(OB_STYLE_ID)?.remove();
    expect(hasObStyles()).toBe(false);

    ensureObStyles();
    expect(hasObStyles()).toBe(true);
  });

  it('hasObStyles reflects presence without injecting', () => {
    expect(hasObStyles()).toBe(false);
  });
});
