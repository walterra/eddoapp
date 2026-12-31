/**
 * Tests for merging activities into board columns: context/date grouping,
 * per-group deduplication, activity-only rows, filtering, and durations.
 */
import { describe, expect, it } from 'vitest';

import { type Activity, type Todo } from '@eddo/core-shared';

import { buildMergedBoardColumns } from './board_activity_merge';
import { type BoardFilter } from './board_columns';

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

function makeActivity(todo: Todo, from: string, to: string | null): Activity {
  return { doc: todo, from, id: todo._id, to };
}

const ALL: BoardFilter = { contexts: [], tags: [], status: 'all' };

describe('buildMergedBoardColumns', () => {
  it('groups todos by context and date, columns sorted by context', () => {
    const columns = buildMergedBoardColumns(
      [
        makeTodo('w1', { context: 'work', title: 'Write docs', due: '2026-12-22' }),
        makeTodo('p1', { context: 'private', title: 'Plan trip', due: '2026-12-23' }),
      ],
      [],
      ALL,
    );
    expect(columns.map((column) => column.context)).toEqual(['private', 'work']);
    expect(columns[0]?.groups[0]?.date).toBe('2026-12-23');
    expect(columns[0]?.groups[0]?.entries[0]?.todo._id).toBe('p1');
  });

  it('adds activity rows on their own date and records durations', () => {
    const todo = makeTodo('w1', { context: 'work' });
    const columns = buildMergedBoardColumns(
      [todo],
      [makeActivity(todo, '2026-12-21T09:00:00.000Z', '2026-12-21T10:00:00.000Z')],
      ALL,
    );
    expect(columns).toHaveLength(1);
    const dates = columns[0]!.groups.map((group) => group.date);
    expect(dates).toEqual(['2026-12-21', '2026-12-22']);
    const activityGroup = columns[0]!.groups[0]!;
    expect(activityGroup.duration).toBe('1h');
    expect(activityGroup.entries[0]).toMatchObject({ kind: 'activity', todo });
    expect(columns[0]!.duration).toBe('1h');
  });

  it('deduplicates activities whose todo renders in the same date group', () => {
    const todo = makeTodo('w1', { context: 'work', due: '2026-12-22' });
    const columns = buildMergedBoardColumns(
      [todo],
      [makeActivity(todo, '2026-12-22T09:00:00.000Z', '2026-12-22T10:00:00.000Z')],
      ALL,
    );
    const group = columns[0]!.groups[0]!;
    expect(group.entries).toHaveLength(1);
    expect(group.entries[0]).toMatchObject({ kind: 'todo' });
    expect(group.duration).toBe('1h');
  });

  it('shows one activity-only row per todo even with several entries', () => {
    const todo = makeTodo('x1', { context: 'work', due: '2026-12-30' });
    const columns = buildMergedBoardColumns(
      [],
      [
        makeActivity(todo, '2026-12-21T09:00:00.000Z', '2026-12-21T10:00:00.000Z'),
        makeActivity(todo, '2026-12-21T11:00:00.000Z', '2026-12-21T12:00:00.000Z'),
      ],
      ALL,
    );
    const entries = columns[0]!.groups[0]!.entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]?.kind).toBe('activity');
  });

  it('applies context, status, and tag filters to todos and activities alike', () => {
    const todo = makeTodo('w1', { context: 'work', tags: ['gtd:next'] });
    const other = makeTodo('h1', { context: 'home' });
    const filter: BoardFilter = { contexts: ['work'], tags: [], status: 'incomplete' };
    const columns = buildMergedBoardColumns(
      [todo, { ...other, completed: '2026-12-22T10:00:00.000Z' }],
      [
        makeActivity(todo, '2026-12-21T09:00:00.000Z', null),
        makeActivity(other, '2026-12-21T09:00:00.000Z', null),
      ],
      filter,
    );
    expect(columns.map((column) => column.context)).toEqual(['work']);
    expect(columns[0]!.groups.map((group) => group.date)).toEqual(['2026-12-21', '2026-12-22']);
  });

  it('drops children like the React board does', () => {
    const columns = buildMergedBoardColumns([makeTodo('c1', { parentId: 'p' })], [], ALL);
    expect(columns).toHaveLength(0);
  });

  it('applies the time-tracking filter to todos and activities alike', () => {
    const tracking = makeTodo('a1', { context: 'work' });
    const idle = makeTodo('a2', { context: 'work' });
    const filter: BoardFilter = {
      contexts: [],
      tags: [],
      status: 'all',
      timeTracking: 'tracking',
      trackingActiveIds: ['a1'],
    };
    const columns = buildMergedBoardColumns(
      [tracking, idle],
      [
        makeActivity(tracking, '2026-12-21T09:00:00.000Z', null),
        makeActivity(idle, '2026-12-21T09:00:00.000Z', null),
      ],
      filter,
    );
    const entries = columns[0]!.groups[0]!.entries;
    expect(entries.map((entry) => entry.todo._id)).toEqual(['a1']);
  });

  it('creates a column for activity-only contexts', () => {
    const todo = makeTodo('z1', { context: 'errands' });
    const columns = buildMergedBoardColumns(
      [],
      [makeActivity(todo, '2026-12-21T09:00:00.000Z', null)],
      ALL,
    );
    expect(columns.map((column) => column.context)).toEqual(['errands']);
  });

  it('sorts merged entries by title within a date group', () => {
    const columns = buildMergedBoardColumns(
      [makeTodo('t2', { title: 'Zebra task' })],
      [
        makeActivity(
          makeTodo('t1', { title: 'Apple task', due: '2026-12-29' }),
          '2026-12-22T09:00:00.000Z',
          null,
        ),
      ],
      ALL,
    );
    expect(columns[0]!.groups[0]!.entries.map((entry) => entry.todo.title)).toEqual([
      'Apple task',
      'Zebra task',
    ]);
  });
});
