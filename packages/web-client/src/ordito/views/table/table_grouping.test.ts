/**
 * Tests for the context grouping module.
 */
import { describe, expect, it } from 'vitest';

import {
  CONTEXT_DEFAULT,
  formatDuration,
  groupRows,
  type GroupHeaderItem,
  type RenderItem,
} from './table_grouping';

function row(id: string, context: string, duration = 0): Record<string, unknown> {
  return { id, context, active: duration };
}

function rowsOf(items: readonly RenderItem[]): string[] {
  return items
    .filter((item) => item.kind === 'row')
    .map((item) => String((item as { row: Record<string, unknown> }).row['id']));
}

function headersOf(items: readonly RenderItem[]): GroupHeaderItem[] {
  return items.filter((item) => item.kind === 'group') as GroupHeaderItem[];
}

describe('groupRows', () => {
  it('emits a header per context, sections sorted alphabetically', () => {
    const items = groupRows([row('a', 'work'), row('b', 'private'), row('c', 'work')]);

    expect(headersOf(items).map((header) => header.context)).toEqual(['private', 'work']);
    expect(rowsOf(items)).toEqual(['b', 'a', 'c']);
  });

  it('keeps rows in their input order within a group', () => {
    const items = groupRows([row('x', 'work'), row('y', 'work'), row('z', 'work')]);
    expect(rowsOf(items)).toEqual(['x', 'y', 'z']);
  });

  it('counts rows and sums durations per group header', () => {
    const items = groupRows([
      row('a', 'work', 90000),
      row('b', 'work', 60000),
      row('c', 'home', 30000),
    ]);

    const work = headersOf(items).find((header) => header.context === 'work');
    expect(work).toMatchObject({ rowCount: 2, duration: '2m' });
    expect(headersOf(items)[0]?.duration).toBe('30s');
  });

  it('falls back to the default context for empty contexts', () => {
    const items = groupRows([row('a', ''), row('b', CONTEXT_DEFAULT)]);
    expect(headersOf(items)).toHaveLength(1);
    expect(headersOf(items)[0]?.context).toBe(CONTEXT_DEFAULT);
    expect(rowsOf(items)).toEqual(['a', 'b']);
  });

  it('returns no items for no rows', () => {
    expect(groupRows([])).toEqual([]);
  });
});

describe('formatDuration', () => {
  it('formats zero and positive durations', () => {
    expect(formatDuration(0)).toBe('');
    expect(formatDuration(120000)).toBe('2m');
  });
});
