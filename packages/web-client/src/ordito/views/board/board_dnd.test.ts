/**
 * Tests for the drag-and-drop module: the pure move computation for
 * date/column drops (the wiring itself is covered in board_view.test.ts).
 */
import { describe, expect, it } from 'vitest';

import { type Todo } from '@eddo/core-shared';

import { applyDrop } from './board_dnd';

function makeTodo(overrides: Partial<Todo> = {}): Todo {
  return {
    _id: 'a',
    _rev: '1-abc',
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: '2026-12-22',
    link: null,
    repeat: null,
    tags: [],
    title: 'todo a',
    version: 'alpha4',
    ...overrides,
  };
}

describe('applyDrop', () => {
  it('updates the due date on a same-column date drop', () => {
    const moved = applyDrop(makeTodo(), { kind: 'date', context: 'work', date: '2026-12-25' });
    expect(moved).toEqual({ ...makeTodo(), due: '2026-12-25' });
  });

  it('keeps the time-of-day suffix when moving dates', () => {
    const moved = applyDrop(makeTodo({ due: '2026-12-22T14:30:00.000Z' }), {
      kind: 'date',
      context: 'work',
      date: '2026-12-25',
    });
    expect(moved?.due).toBe('2026-12-25T14:30:00.000Z');
  });

  it('moves context and due date on a cross-column date drop', () => {
    const moved = applyDrop(makeTodo(), { kind: 'date', context: 'home', date: '2026-12-25' });
    expect(moved).toEqual({ ...makeTodo(), context: 'home', due: '2026-12-25' });
  });

  it('changes only the context on a column drop', () => {
    const moved = applyDrop(makeTodo(), { kind: 'column', context: 'home' });
    expect(moved).toEqual({ ...makeTodo(), context: 'home' });
  });

  it('returns null for no-op drops', () => {
    expect(applyDrop(makeTodo(), { kind: 'date', context: 'work', date: '2026-12-22' })).toBeNull();
    expect(applyDrop(makeTodo(), { kind: 'column', context: 'work' })).toBeNull();
  });

  it('treats an empty context as the default context', () => {
    const moved = applyDrop(makeTodo({ context: '' }), { kind: 'column', context: 'home' });
    expect(moved?.context).toBe('home');
    expect(applyDrop(makeTodo({ context: '' }), { kind: 'column', context: 'private' })).toBeNull();
  });
});
