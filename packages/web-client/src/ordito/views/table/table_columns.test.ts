/**
 * Unit tests for the pure todo-table column definitions.
 */
import { describe, expect, it } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import {
  TABLE_COLUMNS,
  cellText,
  formatCompleted,
  formatTags,
  gridColumnDefs,
  hasRunningTracker,
  isTableColumnId,
  todoToRow,
} from './table_columns';

function makeTodo(overrides: Partial<Todo> = {}): Todo {
  return {
    _id: 'a',
    _rev: '1-abc',
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: '2026-12-28',
    link: null,
    repeat: null,
    tags: [],
    title: 'todo a',
    version: 'alpha4',
    ...overrides,
  };
}

describe('todoToRow', () => {
  it('maps todo fields onto raw grid row values', () => {
    const row = todoToRow(
      makeTodo({ tags: ['urgent', 'gtd:next'], completed: '2026-12-01T09:30:00.000Z' }),
    );

    expect(row).toEqual({
      id: 'a',
      title: 'todo a',
      context: 'work',
      tags: ['urgent', 'gtd:next'],
      due: '2026-12-28',
      completed: '2026-12-01T09:30:00.000Z',
      active: false,
    });
  });

  it('derives the active flag from a running tracker entry', () => {
    expect(hasRunningTracker(makeTodo({ active: { '2026-12-28': null } }))).toBe(true);
    expect(hasRunningTracker(makeTodo({ active: { '2026-12-28': '120' } }))).toBe(false);
  });
});

describe('column defs', () => {
  it('covers every table column in display order', () => {
    expect(gridColumnDefs().map((def) => def.id)).toEqual(TABLE_COLUMNS.map((column) => column.id));
  });

  it('narrows known column ids', () => {
    expect(isTableColumnId('title')).toBe(true);
    expect(isTableColumnId('nonsense')).toBe(false);
  });
});

describe('cellText', () => {
  it('joins tags and formats completion timestamps', () => {
    expect(formatTags(['urgent', 'gtd:next'])).toBe('urgent, gtd:next');
    expect(formatCompleted('2026-12-01T09:30:00.000Z')).toBe('2026-12-01 09:30');
    expect(formatCompleted(null)).toBe('');
  });

  it('renders each column type', () => {
    const row = todoToRow(makeTodo({ tags: ['x', 'y'] }));

    expect(cellText('id', row)).toBe('a');
    expect(cellText('title', row)).toBe('todo a');
    expect(cellText('context', row)).toBe('work');
    expect(cellText('tags', row)).toBe('x, y');
    expect(cellText('due', row)).toBe('2026-12-28');
    expect(cellText('completed', row)).toBe('');
    expect(cellText('active', row)).toBe('');
    expect(cellText('active', { ...row, active: true })).toBe('\u25CF');
  });

  it('renders null-ish scalar cells as empty strings', () => {
    expect(cellText('title', { title: null })).toBe('');
    expect(cellText('title', {})).toBe('');
  });
});
