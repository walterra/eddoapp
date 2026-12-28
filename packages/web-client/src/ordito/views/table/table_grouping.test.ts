/**
 * Tests for the context grouping module (native groupBy support).
 */
import { describe, expect, it } from 'vitest';

import type { GridGroupItem } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import {
  CONTEXT_DEFAULT,
  contextGroupLabel,
  formatDuration,
  sortTodosByContext,
  toGroupHeader,
  type GroupLabel,
} from './table_grouping';

function makeTodo(id: string, context: string): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active: {},
    completed: null,
    context,
    description: '',
    due: '2026-12-28',
    link: null,
    repeat: null,
    tags: [],
    title: id,
    version: 'alpha4',
  };
}

function row(id: string, context: string, duration = 0): Record<string, unknown> {
  return { id, context, active: duration };
}

describe('contextGroupLabel', () => {
  it('sums durations and counts rows per group', () => {
    const label = contextGroupLabel([row('a', 'work', 90000), row('b', 'work', 60000)]);
    expect(label).toEqual({ context: 'work', duration: '2m', rowCount: 2 });
  });

  it('falls back to the default context for empty contexts', () => {
    const label = contextGroupLabel([row('a', '')]);
    expect(label.context).toBe(CONTEXT_DEFAULT);
  });

  it('formats an empty group as no duration', () => {
    const label = contextGroupLabel([row('a', 'home')]);
    expect(label.duration).toBe('');
    expect(label.rowCount).toBe(1);
  });
});

describe('sortTodosByContext', () => {
  it('orders todos by context alphabetically', () => {
    const todos = [makeTodo('a', 'work'), makeTodo('b', 'home'), makeTodo('c', 'alpha')];
    expect(sortTodosByContext(todos).map((todo) => todo._id)).toEqual(['c', 'b', 'a']);
  });

  it('keeps rows in their input order within a group', () => {
    const todos = [makeTodo('x', 'work'), makeTodo('y', 'work'), makeTodo('z', 'home')];
    expect(sortTodosByContext(todos).map((todo) => todo._id)).toEqual(['z', 'x', 'y']);
  });

  it('counts empty contexts as the default context', () => {
    const todos = [makeTodo('a', ''), makeTodo('b', CONTEXT_DEFAULT), makeTodo('c', 'work')];
    expect(sortTodosByContext(todos).map((todo) => todo._id)).toEqual(['a', 'b', 'c']);
  });

  it('does not mutate the input list', () => {
    const todos = [makeTodo('a', 'work'), makeTodo('b', 'home')];
    sortTodosByContext(todos);
    expect(todos.map((todo) => todo._id)).toEqual(['a', 'b']);
  });
});

describe('toGroupHeader', () => {
  it('maps a native group item onto the render shape', () => {
    const label: GroupLabel = { context: 'home', duration: '30s', rowCount: 2 };
    const item: GridGroupItem = {
      kind: 'group',
      key: 'home',
      label: contextGroupLabel([row('a', 'home', 30000), row('b', 'home')]),
      rowIds: [0, 1],
    };

    expect(toGroupHeader(item)).toEqual({ kind: 'group', ...label });
    expect(toGroupHeader(item).duration).toBe('30s');
  });

  it('falls back to the default context label for empty groups', () => {
    const item: GridGroupItem = {
      kind: 'group',
      key: '',
      label: contextGroupLabel([row('a', '')]),
      rowIds: [0],
    };
    expect(toGroupHeader(item).context).toBe(CONTEXT_DEFAULT);
  });
});

describe('formatDuration', () => {
  it('formats zero and positive durations', () => {
    expect(formatDuration(0)).toBe('');
    expect(formatDuration(120000)).toBe('2m');
  });
});
