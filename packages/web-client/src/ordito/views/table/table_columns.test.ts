/**
 * Unit tests for the pure todo-table column definitions.
 */
import { describe, expect, it } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import {
  TABLE_COLUMNS,
  cellText,
  formatCompleted,
  formatRepeat,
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
      status: true,
      id: 'a',
      title: 'todo a',
      context: 'work',
      subtasks: '',
      tags: ['urgent', 'gtd:next'],
      due: '2026-12-28',
      completed: '2026-12-01T09:30:00.000Z',
      repeat: null,
      link: null,
      description: '',
      active: 0,
      actions: '',
    });
  });

  it('stores the tracked duration in milliseconds on the active column', () => {
    const row = todoToRow(
      makeTodo({ active: { '2026-12-28T10:00:00.000Z': '2026-12-28T10:02:00.000Z' } }),
    );
    expect(row.active).toBe(120000);
  });

  it('derives the status flag from completion', () => {
    expect(todoToRow(makeTodo()).status).toBe(false);
    expect(todoToRow(makeTodo({ completed: '2026-12-01' })).status).toBe(true);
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
  });

  it('formats the repeat and description columns', () => {
    expect(formatRepeat(null)).toBe('-');
    expect(formatRepeat(7)).toBe('7 days');

    const repeating = todoToRow(makeTodo({ repeat: 7, description: 'notes', link: 'x' }));
    expect(cellText('repeat', repeating)).toBe('7 days');
    expect(cellText('description', repeating)).toBe('notes');
    expect(cellText('link', repeating)).toBe('');
    expect(cellText('description', todoToRow(makeTodo()))).toBe('-');
  });

  it('renders widget columns as empty text', () => {
    const row = todoToRow(makeTodo({ tags: ['x', 'y'] }));

    expect(cellText('status', row)).toBe('');
    expect(cellText('subtasks', row)).toBe('');
    expect(cellText('link', row)).toBe('');
    expect(cellText('actions', row)).toBe('');
  });

  it('renders null-ish scalar cells as empty strings', () => {
    expect(cellText('title', { title: null })).toBe('');
    expect(cellText('title', {})).toBe('');
  });
});
