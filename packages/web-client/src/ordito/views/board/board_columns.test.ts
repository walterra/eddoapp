/**
 * Unit tests for the board view's pure column grouping logic.
 */
import { describe, expect, it } from 'vitest';

import { type Todo } from '@eddo/core-shared';

import {
  type BoardFilter,
  buildBoardColumns,
  filterBoardTodos,
  shiftRange,
  weekRange,
} from './board_columns';

function makeTodo(id: string, overrides: Partial<Todo> = {}): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: '2026-12-22',
    link: null,
    repeat: null,
    tags: [],
    title: `todo ${id}`,
    version: 'alpha4',
    ...overrides,
  };
}

const NO_FILTER: BoardFilter = { contexts: [], tags: [], status: 'all' };

describe('weekRange', () => {
  it('returns the Monday-based week containing the reference date', () => {
    // 2026-12-23 is a Wednesday; the Monday-based week runs 21 → 27.
    const range = weekRange(new Date(2026, 11, 23, 12, 0));
    expect(range).toEqual({ start: '2026-12-21', end: '2026-12-27' });
  });

  it('treats Monday as the first day of the week', () => {
    const range = weekRange(new Date(2026, 11, 21, 0, 0));
    expect(range.start).toBe('2026-12-21');
    expect(range.end).toBe('2026-12-27');
  });

  it('handles Sunday as the last day of its week', () => {
    const range = weekRange(new Date(2026, 11, 27, 23, 59));
    expect(range).toEqual({ start: '2026-12-21', end: '2026-12-27' });
  });
});

describe('shiftRange', () => {
  it('shifts both bounds by whole weeks', () => {
    const range = { start: '2026-12-21', end: '2026-12-27' };
    expect(shiftRange(range, 1)).toEqual({ start: '2026-12-28', end: '2027-01-03' });
    expect(shiftRange(range, -1)).toEqual({ start: '2026-12-14', end: '2026-12-20' });
  });

  it('crosses month and year boundaries correctly', () => {
    const range = { start: '2026-12-28', end: '2027-01-03' };
    expect(shiftRange(range, 1)).toEqual({ start: '2027-01-04', end: '2027-01-10' });
  });
});

describe('filterBoardTodos', () => {
  it('drops child todos', () => {
    const child = makeTodo('c1', { parentId: 'p1' });
    expect(filterBoardTodos([child], NO_FILTER)).toEqual([]);
  });

  it('filters by selected contexts', () => {
    const work = makeTodo('w1', { context: 'work' });
    const home = makeTodo('h1', { context: 'home' });
    const filtered = filterBoardTodos([work, home], { ...NO_FILTER, contexts: ['home'] });
    expect(filtered.map((todo) => todo._id)).toEqual(['h1']);
  });

  it('maps an empty context to the default context', () => {
    const contextless = makeTodo('n1', { context: '' });
    const filtered = filterBoardTodos([contextless], { ...NO_FILTER, contexts: ['private'] });
    expect(filtered).toEqual([contextless]);
  });

  it('filters by completion status', () => {
    const open = makeTodo('o1');
    const done = makeTodo('d1', { completed: '2026-12-22T10:00:00.000Z' });
    expect(
      filterBoardTodos([open, done], { ...NO_FILTER, status: 'completed' }).map((t) => t._id),
    ).toEqual(['d1']);
    expect(
      filterBoardTodos([open, done], { ...NO_FILTER, status: 'incomplete' }).map((t) => t._id),
    ).toEqual(['o1']);
  });

  it('keeps todos sharing any selected tag', () => {
    const tagged = makeTodo('t1', { tags: ['urgent', 'gtd:next'] });
    const plain = makeTodo('t2');
    const filtered = filterBoardTodos([tagged, plain], { ...NO_FILTER, tags: ['urgent'] });
    expect(filtered.map((todo) => todo._id)).toEqual(['t1']);
  });

  it('filters by running time tracker', () => {
    const tracking = makeTodo('a1');
    const idle = makeTodo('a2');
    const filter = { ...NO_FILTER, timeTracking: 'tracking' as const, trackingActiveIds: ['a1'] };
    expect(filterBoardTodos([tracking, idle], filter).map((todo) => todo._id)).toEqual(['a1']);
  });

  it('filters out running time trackers', () => {
    const tracking = makeTodo('a1');
    const idle = makeTodo('a2');
    const filter = {
      ...NO_FILTER,
      timeTracking: 'not-tracking' as const,
      trackingActiveIds: ['a1'],
    };
    expect(filterBoardTodos([tracking, idle], filter).map((todo) => todo._id)).toEqual(['a2']);
  });

  it('ignores the tracking filter when set to all', () => {
    const tracking = makeTodo('a1');
    const idle = makeTodo('a2');
    const filter = { ...NO_FILTER, timeTracking: 'all' as const, trackingActiveIds: ['a1'] };
    expect(filterBoardTodos([tracking, idle], filter).map((todo) => todo._id)).toEqual([
      'a1',
      'a2',
    ]);
  });
});

describe('buildBoardColumns', () => {
  it('returns no columns for empty input', () => {
    expect(buildBoardColumns([], NO_FILTER)).toEqual([]);
  });

  it('groups todos by context with columns sorted by name', () => {
    const columns = buildBoardColumns(
      [makeTodo('w1', { context: 'work' }), makeTodo('p1', { context: 'private' })],
      NO_FILTER,
    );
    expect(columns.map((column) => column.context)).toEqual(['private', 'work']);
  });

  it('groups by due date inside a column with groups sorted by date', () => {
    const columns = buildBoardColumns(
      [
        makeTodo('w2', { due: '2026-12-24T09:00:00.000Z' }),
        makeTodo('w1', { due: '2026-12-21T09:00:00.000Z' }),
      ],
      NO_FILTER,
    );
    expect(columns).toHaveLength(1);
    expect(columns[0].groups.map((group) => group.date)).toEqual(['2026-12-21', '2026-12-24']);
  });

  it('sorts cards by title within a date group', () => {
    const columns = buildBoardColumns(
      [
        makeTodo('z', { title: 'Zebra task' }),
        makeTodo('a', { title: 'Apple task' }),
        makeTodo('m', { title: 'Mango task' }),
      ],
      NO_FILTER,
    );
    expect(columns[0].groups[0].todos.map((todo) => todo.title)).toEqual([
      'Apple task',
      'Mango task',
      'Zebra task',
    ]);
  });

  it('applies filters before grouping', () => {
    const done = makeTodo('d1', { completed: '2026-12-22T10:00:00.000Z' });
    const open = makeTodo('o1');
    const columns = buildBoardColumns([done, open], { ...NO_FILTER, status: 'incomplete' });
    expect(columns[0].groups[0].todos.map((todo) => todo._id)).toEqual(['o1']);
  });
});
