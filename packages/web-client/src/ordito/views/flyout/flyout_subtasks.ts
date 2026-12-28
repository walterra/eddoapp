/**
 * Subtasks section for the ordito flyout (view mode).
 *
 * Port of the React SubtasksView: child list via the keyed children
 * resource with completion marks; rows open the child in the flyout. No
 * children renders nothing (mirrors the React component).
 */

import { computed, html, type TemplateResult } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import { childTodosResource } from '../../parent_child_resources';

import { flyout } from './flyout_state';

const LABEL_CLASS =
  'text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide';

/** One child row: completion mark + title; click opens it. */
function childRow(child: Todo): TemplateResult {
  return html`<button
    type="button"
    class="flex w-full items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-left dark:border-neutral-600 dark:bg-neutral-900/50"
    onclick=${(): void => flyout.openTodo(child)}
  >
    <span>${child.completed !== null ? '✓' : '○'}</span> <span class="text-sm">${child.title}</span>
  </button>`;
}

/** The subtasks section; hidden while loading or without children. */
export function subtaskList(todoId: string): TemplateResult {
  const resource = childTodosResource(todoId);
  const rows = computed(() => (resource().data ?? []).map(childRow));
  const count = computed(() => {
    const children = resource.peek().data ?? [];
    const done = children.filter((child) => child.completed !== null).length;
    return `Subtasks (${done}/${children.length})`;
  });
  const hidden = computed(() => {
    const children = resource.peek().data;
    return children === undefined || children.length === 0 ? 'true' : undefined;
  });
  return html`<div hidden="${hidden}"
    ><div class=${LABEL_CLASS}>${count}</div>
    <div class="mt-2 space-y-1">${rows}</div></div>
  </div>`;
}
