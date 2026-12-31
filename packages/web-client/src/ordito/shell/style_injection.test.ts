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

  it('hides dirty markers without hiding field errors', () => {
    injectUiStyles();
    const host = document.createElement('div');
    host.innerHTML =
      '<div class="oc-field oc-field--dirty"><label class="oc-field__label">Email</label><span class="oc-field__dirty">edited</span><span class="oc-field__error">Invalid email</span></div>';
    document.body.append(host);

    const dirty = host.querySelector<HTMLElement>('.oc-field__dirty')!;
    const error = host.querySelector<HTMLElement>('.oc-field__error')!;
    expect(getComputedStyle(dirty).display).toBe('none');
    expect(getComputedStyle(error).display).not.toBe('none');
    expect(error.textContent).toBe('Invalid email');
    expect(document.getElementById(UI_STYLE_ID)?.textContent).toContain(
      '.oc-field--dirty .oc-field__label::after { content: none; }',
    );
    host.remove();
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
