/**
 * Subtasks popover for the ordito board view.
 *
 * Mirrors subtasks_popover.tsx: the card indicator shows the completed/total
 * counts; clicking it opens a portalled popover anchored on the indicator.
 * Children load lazily through the per-parent keyed resource (one fetch per
 * parent, cached), and the kit's built-in outside-click/Escape dismissal
 * (@orditojs/core's `overlay()`) tears everything down.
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
 * Fetches the children resource and portals the content next to the anchor
 * with the kit's built-in outside-click/Escape dismissal; the trigger anchor
 * itself never dismisses, so its own click reopens the popover.
 *
 * @param todoId the parent todo whose children the popover lists
 * @param anchor the indicator element the popover positions against
 * @return a close function that also runs on dismissal
 */
export function openSubtasksPopover(todoId: string, anchor: Element): () => void {
  const children = childrenResource(todoId);
  void children.refresh();
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    pop.dispose();
  };
  const pop = popover({
    anchor,
    content: subtaskPopoverContent(children),
    placement: 'bottom-start',
    class: 'ob-subtasks-popover',
    dismissOnOutsideClick: true,
    dismissOnEscape: true,
    onDismiss: close,
    isTargetOutside: (target): boolean =>
      target instanceof Node && !anchor.contains(target) && !pop.element.contains(target),
  });
  return close;
}
