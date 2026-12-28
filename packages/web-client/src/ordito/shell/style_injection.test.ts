/**
 * Tests for idempotent ui-components style injection.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { hasUiStyles, injectUiStyles, UI_STYLE_ID } from './style_injection';

afterEach(() => {
  document.getElementById(UI_STYLE_ID)?.remove();
});

describe('injectUiStyles', () => {
  it('injects the ui-components stylesheet into head', () => {
    const before = document.head.childElementCount;
    injectUiStyles();

    const style = document.getElementById(UI_STYLE_ID);
    expect(style).not.toBeNull();
    expect(document.head.childElementCount).toBe(before + 1);
    expect(style?.textContent).toContain('.oc-btn');
  });

  it('never duplicates the style tag', () => {
    injectUiStyles();
    injectUiStyles();
    injectUiStyles();

    expect(document.querySelectorAll(`#${UI_STYLE_ID}`)).toHaveLength(1);
    expect(document.head.querySelectorAll(`#${UI_STYLE_ID}`).length).toBe(1);
  });

  it('re-injects after the tag is removed', () => {
    injectUiStyles();
    document.getElementById(UI_STYLE_ID)?.remove();
    expect(hasUiStyles()).toBe(false);

    injectUiStyles();
    expect(hasUiStyles()).toBe(true);
  });

  it('hasUiStyles reflects presence without injecting', () => {
    expect(hasUiStyles()).toBe(false);
  });
});
