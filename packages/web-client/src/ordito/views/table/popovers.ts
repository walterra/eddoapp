/**
 * Per-row popovers for the ordito table: tags and subtasks.
 *
 * Mirrors components/tags_popover.tsx and components/subtasks_popover.tsx
 * with @orditojs/ui-components' anchored popover(). Popovers open
 * imperatively from a click handler, so the trigger's element is passed as
 * the anchor; one manager per view owns the single open popover and its
 * dismiss listeners (Escape or click outside).
 *
 * Workaround for popover() lacking a built-in trigger mode the way
 * dropdown() has one (walterra/ordito#99): the manager owns the
 * imperative open/close lifecycle instead of the kit.
 */

import {
  computed,
  html,
  signal,
  type OverlayPlacement,
  type OverlayResult,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import type { SubtaskCount } from './children';
import { childTodosResource } from './children';
import { formatTags } from './table_columns';

/** Owns the single open row popover and its dismiss wiring. */
export interface PopoverManager {
  /**
   * Opens (or replaces) the popover anchored at the element.
   *
   * @param anchor trigger element the popover positions against
   * @param content popover body
   * @param placement popover placement; defaults to bottom-start
   */
  open(anchor: Element, content: TemplateResult, placement?: OverlayPlacement): void;
  /** Closes the open popover, if any. */
  close(): void;
  /** Closes and detaches the dismiss listeners. */
  dispose(): void;
}

/**
 * Creates a popover manager.
 *
 * @return the manager handle
 */
export function createPopoverManager(): PopoverManager {
  let active: OverlayResult | null = null;
  let anchor: Element | null = null;

  const removeListeners = (): void => {
    document.removeEventListener('mousedown', onOutsideClick);
    document.removeEventListener('keydown', onKeyDown);
  };
  const onOutsideClick = (event: MouseEvent): void => {
    const target = event.target as Node;
    if (active?.element.contains(target) || anchor?.contains(target)) return;
    close();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
  };
  function close(): void {
    active?.dispose();
    active = null;
    anchor = null;
    removeListeners();
  }

  return {
    open(
      openAnchor: Element,
      content: TemplateResult,
      placement: OverlayPlacement = 'bottom-start',
    ): void {
      close();
      anchor = openAnchor;
      active = popover({ anchor: openAnchor, content, placement });
      document.addEventListener('mousedown', onOutsideClick);
      document.addEventListener('keydown', onKeyDown);
    },
    close,
    dispose: close,
  };
}

/** Surface the subtasks cell reads from the controller. */
export interface SubtaskCountsSurface {
  readonly subtaskCounts: Signal<ReadonlyMap<string, SubtaskCount>>;
}

/** Renders one subtask line inside the popover. */
function subtaskLine(child: Todo): TemplateResult {
  const completed = child.completed !== null;
  return html`<li class=${completed ? 'table-subtask table-subtask--done' : 'table-subtask'}>
    ${completed ? '\u2611' : '\u2610'} ${child.title}
  </li>`;
}

/**
 * Builds the subtasks popover body for one parent todo.
 *
 * Fetches the parent's children through the keyed resource and renders
 * them as they settle (signal-of-array binding re-renders the list).
 *
 * @param parentId the parent todo id
 * @return a signal-driven popover body template
 */
export function subtasksPopoverContent(parentId: string): TemplateResult {
  const children = signal<readonly Todo[]>([]);
  const settled = signal(false);
  const loadingClass = computed(() =>
    settled() ? 'table-popover-note table-cell-hidden' : 'table-popover-note',
  );
  const emptyClass = computed(() =>
    settled() && children().length === 0
      ? 'table-popover-note'
      : 'table-popover-note table-cell-hidden',
  );
  const lines = computed(() =>
    [...children()].sort((a, b) => a.title.localeCompare(b.title)).map(subtaskLine),
  );
  void childTodosResource([parentId])
    .refresh()
    .then((state) => {
      if (state.data !== undefined) children.set(state.data);
      settled.set(true);
    })
    .catch(() => {
      children.set([]);
      settled.set(true);
    });
  return html`<div class="table-subtasks-popover">
    <p class=${loadingClass}>Loading...</p>
    <p class=${emptyClass}>No subtasks.</p>
    <ul class="table-subtask-list">
      ${lines}
    </ul>
  </div>`;
}

/**
 * Builds the tags popover body for one todo.
 *
 * @param todo the todo whose tags are listed
 * @return a popover body template
 */
export function tagsPopoverContent(todo: Todo): TemplateResult {
  if (todo.tags.length === 0) {
    return html`<p class="table-popover-note">No tags.</p>`;
  }
  return html`<ul class="table-tag-list">
    ${todo.tags.map((tag) => html`<li>${tag}</li>`)}
  </ul>`;
}

/**
 * Subtasks cell: count trigger opening the children popover.
 *
 * @param surface controller surface exposing subtask counts
 * @param todo the parent todo
 * @param manager the view's popover manager
 * @return a cell template
 */
export function subtasksCell(
  surface: SubtaskCountsSurface,
  todo: Todo,
  manager: PopoverManager,
): TemplateResult {
  const label = computed(() => {
    const count = surface.subtaskCounts().get(todo._id);
    return count === undefined ? '-' : `${count.completed}/${count.total}`;
  });
  return html`<button
    type="button"
    class="cell-subtasks table-cell"
    title="Subtasks"
    onclick=${(event: MouseEvent) => manager.open(event.currentTarget as Element, subtasksPopoverContent(todo._id))}
  >
    ${label}
  </button>`;
}

/**
 * Tags cell: tag text trigger opening the tags popover.
 *
 * @param todo the todo whose tags are shown
 * @param manager the view's popover manager
 * @return a cell template
 */
export function tagsCell(todo: Todo, manager: PopoverManager): TemplateResult {
  return html`<button
    type="button"
    class="cell-tags table-cell"
    title="Tags"
    onclick=${(event: MouseEvent) => manager.open(event.currentTarget as Element, tagsPopoverContent(todo))}
  >
    ${formatTags(todo.tags)}
  </button>`;
}
