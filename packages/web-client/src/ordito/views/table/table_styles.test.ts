/**
 * Tests for idempotent table-density stylesheet injection.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { ensureTableStyles, hasTableStyles, TABLE_STYLE_ID, tableStyles } from './table_styles';

afterEach(() => {
  document.getElementById(TABLE_STYLE_ID)?.remove();
});

describe('ensureTableStyles', () => {
  it('injects the density stylesheet into head', () => {
    const before = document.head.childElementCount;
    ensureTableStyles();

    const style = document.getElementById(TABLE_STYLE_ID);
    expect(style).not.toBeNull();
    expect(document.head.childElementCount).toBe(before + 1);
    expect(style?.textContent).toBe(tableStyles);
  });

  it('never duplicates the style tag', () => {
    ensureTableStyles();
    ensureTableStyles();
    ensureTableStyles();

    expect(document.querySelectorAll(`#${TABLE_STYLE_ID}`)).toHaveLength(1);
  });

  it('re-injects after the tag is removed', () => {
    ensureTableStyles();
    document.getElementById(TABLE_STYLE_ID)?.remove();
    expect(hasTableStyles()).toBe(false);

    ensureTableStyles();
    expect(hasTableStyles()).toBe(true);
  });

  it('scopes every rule under .todo-table (additive over ob_styles)', () => {
    const selectors = tableStyles
      .split('}')
      .map((block) => block.split('{')[0]?.trim())
      .filter((selector) => selector !== undefined && selector !== '');
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      for (const part of selector.split(',')) {
        expect(part.trim()).toMatch(/^\.todo-table /);
      }
    }
  });

  it('carries the reference density and chip rules', () => {
    expect(tableStyles).toContain('.todo-table .table-cell-wrap { padding: 4px 8px; }');
    expect(tableStyles).toContain('.todo-table .table-row { font-size: 0.75rem; min-height: 36px');
    expect(tableStyles).toContain('border: none; background: transparent');
    expect(tableStyles).toContain('.todo-table .table-tag-chip');
    expect(tableStyles).toContain('border-radius: 9999px');
  });

  it('hasTableStyles reflects presence without injecting', () => {
    expect(hasTableStyles()).toBe(false);
  });
});
