/**
 * Drag-and-drop drop semantics for the ordito board view.
 *
 * ordito ships no drag-and-drop primitive (walterra/ordito#92), so the board
 * wires HTML5 drag events itself: cards are draggable, date groups and column
 * headers are drop zones, and this module holds the dragged-id store plus the
 * pure move computation. A drop on a date group updates the todo's due date
 * and, when the target group lives in another column, its context too; a drop
 * on a column header updates only the context. No-ops return null so the
 * view skips the server round trip.
 */

import { type Todo } from '@eddo/core-shared';

import { CONTEXT_DEFAULT } from '../../../constants';

/** Where a card was dropped: a date group or a column header. */
export type BoardDropTarget =
  | { readonly kind: 'date'; readonly context: string; readonly date: string }
  | { readonly kind: 'column'; readonly context: string };

/**
 * Computes the moved todo for a drop, or null when nothing changes.
 *
 * Date drops rewrite the due date (keeping any time-of-day suffix) and move
 * the todo into the target context. Column drops only change the context.
 *
 * @param todo the dragged todo
 * @param target the drop zone
 * @return the updated todo, or null when the drop is a no-op
 */
export function applyDrop(todo: Todo, target: BoardDropTarget): Todo | null {
  const contextChanged = (todo.context || CONTEXT_DEFAULT) !== target.context;
  if (target.kind === 'column') {
    return contextChanged ? { ...todo, context: target.context } : null;
  }
  const dueChanged = todo.due.slice(0, 10) !== target.date;
  if (!contextChanged && !dueChanged) return null;
  const timeSuffix = todo.due.length > 10 ? todo.due.slice(10) : '';
  return { ...todo, context: target.context, due: `${target.date}${timeSuffix}` };
}

/** Callbacks the drag controller invokes with the dragged todo's id. */
export interface BoardDragCallbacks {
  /** A card was dropped on a date group of the given column. */
  readonly onDropOnDate: (todoId: string, context: string, date: string) => void;
  /** A card was dropped on a column header. */
  readonly onDropOnColumn: (todoId: string, context: string) => void;
}

/** Drag controller: remembers the dragged card and routes drop events. */
export interface BoardDragController {
  /** Untracked read of the dragged todo id. */
  getDraggedId(): string | null;
  /** Remembers the dragged card. */
  beginDrag(todoId: string): void;
  /** Clears the dragged card. */
  endDrag(): void;
  /** Handles a drop on a date group. */
  dropOnDate(context: string, date: string): void;
  /** Handles a drop on a column header. */
  dropOnColumn(context: string): void;
}

/**
 * Creates the board's drag controller.
 *
 * @param callbacks routes resolved drops into todo moves
 * @return the controller
 */
export function createBoardDragController(callbacks: BoardDragCallbacks): BoardDragController {
  let draggedId: string | null = null;
  return {
    getDraggedId: () => draggedId,
    beginDrag: (todoId: string) => {
      draggedId = todoId;
    },
    endDrag: () => {
      draggedId = null;
    },
    dropOnDate: (context: string, date: string) => {
      const todoId = draggedId;
      draggedId = null;
      if (todoId) callbacks.onDropOnDate(todoId, context, date);
    },
    dropOnColumn: (context: string) => {
      const todoId = draggedId;
      draggedId = null;
      if (todoId) callbacks.onDropOnColumn(todoId, context);
    },
  };
}
