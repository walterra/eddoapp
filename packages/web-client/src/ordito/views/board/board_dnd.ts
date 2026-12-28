/**
 * Drag-and-drop wiring for the ordito board view.
 *
 * Moves run through ordito's `draggable()`/`dropZone()` primitives
 * (@orditojs/core): cards are drag sources whose payload is the todo id,
 * date groups and column headers are drop zones. The primitives ship the
 * keyboard move mode for free — cards are focusable (`tabindex="0"`),
 * Space grabs, arrows walk the zones in document order (highlighted with
 * the zone's highlight class), Enter commits the same drop a mouse drop
 * performs, Escape cancels — and the keyboard handler only reacts to keys
 * pressed on the draggable element itself, so Enter/Space on a card's
 * inner buttons never start a grab.
 *
 * Wiring is imperative: `wireBoardDnd` keeps element→binding maps and
 * re-syncs them whenever the merged columns change, binding freshly
 * rendered cards/zones and disposing bindings of removed elements. Move
 * semantics stay pure here: `applyDrop` computes the moved todo (due date +
 * context) or null for a no-op drop.
 */

import {
  draggable,
  dropZone,
  effect,
  type DraggableResult,
  type DropZoneResult,
} from '@orditojs/core';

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

/** Drop-zone highlight class shared by pointer hover and keyboard target. */
export const DND_HIGHLIGHT_CLASS = 'ob-board__drop-target';

/** Class marking the card grabbed in keyboard move mode. */
export const DND_GRABBED_CLASS = 'ob-card--grabbed';

/** Card selector: real cards only — activity rows carry no move interactions. */
const CARD_SELECTOR = '.ob-card[data-todo-id]:not(.ob-card--activity)';

/** Date-group drop-zone selector. */
const DATE_GROUP_SELECTOR = '.ob-board__date-group[data-context][data-date]';

/** Column-header drop-zone selector. */
const COLUMN_HEADER_SELECTOR = '.ob-board__column[data-context] > header';

/** Read-only structural state the sync watches to re-bind after re-renders. */
export interface BoardDndColumnsSource {
  /** Reactive source of the merged columns; any change re-syncs bindings. */
  (): unknown;
}

/** Drop callbacks the wired zones invoke with the dragged todo's id. */
export interface BoardDndCallbacks {
  /** A card was dropped (or keyboard-committed) on a date group. */
  readonly onDropOnDate: (todoId: string, context: string, date: string) => void;
  /** A card was dropped (or keyboard-committed) on a column header. */
  readonly onDropOnColumn: (todoId: string, context: string) => void;
}

/** Options for {@link wireBoardDnd}. */
export interface BoardDndOptions {
  /** Reactive columns source; each change re-syncs the bindings. */
  readonly columns: BoardDndColumnsSource;
  /** Routes resolved drops into todo moves. */
  readonly callbacks: BoardDndCallbacks;
}

/** Extracts a non-empty string payload from a drop event. */
function payloadTodoId(payload: unknown): string | null {
  return typeof payload === 'string' && payload.length > 0 ? payload : null;
}

/** Binds one element as a draggable card source carrying its todo id. */
function bindCard(el: Element): DraggableResult {
  return draggable(el, {
    payload: () => el.getAttribute('data-todo-id') ?? '',
    grabbedClass: DND_GRABBED_CLASS,
  });
}

/** Binds one date group as a drop zone delivering date drops. */
function bindDateGroup(el: Element, callbacks: BoardDndCallbacks): DropZoneResult {
  const context = el.getAttribute('data-context') ?? '';
  const date = el.getAttribute('data-date') ?? '';
  return dropZone(el, {
    highlightClass: DND_HIGHLIGHT_CLASS,
    onDrop: (payload) => {
      const todoId = payloadTodoId(payload);
      if (todoId) callbacks.onDropOnDate(todoId, context, date);
    },
  });
}

/** Binds one column header as a drop zone delivering context-only drops. */
function bindColumnHeader(el: Element, callbacks: BoardDndCallbacks): DropZoneResult {
  const context = el.closest('.ob-board__column')?.getAttribute('data-context') ?? '';
  return dropZone(el, {
    highlightClass: DND_HIGHLIGHT_CLASS,
    onDrop: (payload) => {
      const todoId = payloadTodoId(payload);
      if (todoId) callbacks.onDropOnColumn(todoId, context);
    },
  });
}

/** Disposes and forgets the bindings of elements removed from the DOM. */
function pruneDetached(entries: Map<Element, { dispose(): void }>): void {
  for (const [el, binding] of entries) {
    if (!el.isConnected) {
      binding.dispose();
      entries.delete(el);
    }
  }
}

/** Binds missing sources/zones and disposes bindings of removed elements. */
function syncBindings(
  root: HTMLElement,
  options: BoardDndOptions,
  drags: Map<Element, DraggableResult>,
  zones: Map<Element, DropZoneResult>,
): void {
  for (const el of root.querySelectorAll(CARD_SELECTOR)) {
    if (!drags.has(el)) drags.set(el, bindCard(el));
  }
  for (const el of root.querySelectorAll(DATE_GROUP_SELECTOR)) {
    if (!zones.has(el)) zones.set(el, bindDateGroup(el, options.callbacks));
  }
  for (const el of root.querySelectorAll(COLUMN_HEADER_SELECTOR)) {
    if (!zones.has(el)) zones.set(el, bindColumnHeader(el, options.callbacks));
  }
  pruneDetached(drags);
  pruneDetached(zones);
}

/**
 * Wires drag-and-drop onto the board DOM.
 *
 * Creates a drag source per rendered card and a drop zone per date group and
 * column header, re-syncing whenever the merged columns change (keyed()
 * reuses element identities across data updates). The primitives add the
 * keyboard move mode: Space grabs a card, arrows target zones, Enter commits,
 * Escape cancels.
 *
 * @param root the board container element
 * @param options reactive columns source and drop callbacks
 * @return dispose function stopping the sync and tearing down bindings
 */
export function wireBoardDnd(root: HTMLElement, options: BoardDndOptions): () => void {
  const drags = new Map<Element, DraggableResult>();
  const zones = new Map<Element, DropZoneResult>();
  const syncEffect = effect(() => {
    options.columns();
    syncBindings(root, options, drags, zones);
  });
  return () => {
    syncEffect.dispose();
    for (const binding of drags.values()) binding.dispose();
    for (const binding of zones.values()) binding.dispose();
    drags.clear();
    zones.clear();
  };
}
