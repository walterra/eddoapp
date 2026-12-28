/**
 * Subtasks popover for the ordito board view.
 *
 * Mirrors subtasks_popover.tsx: the card indicator shows the completed/total
 * counts; clicking it opens a portalled popover anchored on the indicator.
 * Children load lazily through the per-parent keyed resource (one fetch per
 * parent, cached), and the popover dismisses on outside click or Escape.
 */

import { computed, html, keyed, type Resource, type TemplateResult } from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import { type Todo } from '@eddo/core-shared';

import { childrenResource } from './board_children';

/** Builds the popover body for one parent's children. */
function subtaskPopoverContent(children: Resource<Todo[]>): TemplateResult {
  const subtasks = computed(() => children().data ?? []);
  const count = computed(() => subtasks().filter((todo) => todo.completed !== null).length);
  return html`<div class="ob-subtasks">
    <div class="ob-subtasks__header">
      <span>Subtasks</span>
      <span class="ob-subtasks__count"
        >${computed(() => `${count()}/${subtasks().length} completed`)}</span
      >
    </div>
    ${keyed(subtasks, { key: (todo) => todo._id }, (todo) => {
      const done = todo.completed !== null;
      return html`<span
        class=${`ob-subtasks__item${done ? ' ob-subtasks__item--done' : ''}`}
        data-todo-id=${todo._id}
        >${todo.title}</span
      >`;
    })}
  </div>`;
}

/**
 * Opens the subtasks popover for a parent todo.
 *
 * Fetches the children resource, portals the content next to the anchor, and
 * registers outside-click/Escape dismissal that tears everything down.
 *
 * @param todoId the parent todo whose children the popover lists
 * @param anchor the indicator element the popover positions against
 * @return a close function that also runs on dismissal
 */
export function openSubtasksPopover(todoId: string, anchor: Element): () => void {
  const children = childrenResource(todoId);
  void children.refresh();
  const pop = popover({
    anchor,
    content: subtaskPopoverContent(children),
    placement: 'bottom-start',
    class: 'ob-subtasks-popover',
  });

  const onDocMouseDown = (event: Event): void => {
    const target = event.target as Node;
    if (!anchor.contains(target) && !pop.element.contains(target)) close();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
  };
  const close = (): void => {
    document.removeEventListener('mousedown', onDocMouseDown);
    document.removeEventListener('keydown', onKeyDown);
    pop.dispose();
  };
  document.addEventListener('mousedown', onDocMouseDown);
  document.addEventListener('keydown', onKeyDown);
  return close;
}
