/**
 * Tests for the drag-and-drop module: move computation for date/column drops
 * and the controller's dragged-id lifecycle.
 */
import { describe, expect, it, vi } from 'vitest';

import { type Todo } from '@eddo/core-shared';

import { applyDrop, createBoardDragController } from './board_dnd';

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

describe('createBoardDragController', () => {
  it('routes date drops with the dragged id and clears the drag', () => {
    const onDropOnDate = vi.fn();
    const controller = createBoardDragController({ onDropOnDate, onDropOnColumn: vi.fn() });

    controller.beginDrag('t1');
    expect(controller.getDraggedId()).toBe('t1');
    controller.dropOnDate('work', '2026-12-25');

    expect(onDropOnDate).toHaveBeenCalledWith('t1', 'work', '2026-12-25');
    expect(controller.getDraggedId()).toBeNull();
  });

  it('routes column drops with the dragged id', () => {
    const onDropOnColumn = vi.fn();
    const controller = createBoardDragController({ onDropOnDate: vi.fn(), onDropOnColumn });

    controller.beginDrag('t2');
    controller.dropOnColumn('home');

    expect(onDropOnColumn).toHaveBeenCalledWith('t2', 'home');
    expect(controller.getDraggedId()).toBeNull();
  });

  it('ignores drops without a preceding drag', () => {
    const onDropOnDate = vi.fn();
    const onDropOnColumn = vi.fn();
    const controller = createBoardDragController({ onDropOnDate, onDropOnColumn });

    controller.dropOnDate('work', '2026-12-25');
    controller.dropOnColumn('home');

    expect(onDropOnDate).not.toHaveBeenCalled();
    expect(onDropOnColumn).not.toHaveBeenCalled();
  });

  it('endDrag cancels the drag', () => {
    const onDropOnColumn = vi.fn();
    const controller = createBoardDragController({ onDropOnDate: vi.fn(), onDropOnColumn });

    controller.beginDrag('t3');
    controller.endDrag();
    controller.dropOnColumn('home');

    expect(onDropOnColumn).not.toHaveBeenCalled();
  });
});
