/**
 * Per-row popovers for the ordito table: tags and subtasks.
 *
 * Mirrors components/tags_popover.tsx and components/subtasks_popover.tsx
 * with @orditojs/ui-components' popover() trigger mode (walterra/ordito#99):
 * the cell renders the kit's built-in trigger and a caller-owned open
 * signal; dismissal (outside click, Escape) comes from the kit, so no
 * imperative popover manager exists anymore.
 */

import {
  computed,
  html,
  signal,
  type Computed,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import type { SubtaskCount } from './children';
import { childTodosResource } from './children';

/** Surface the subtasks cell reads from the controller. */
export interface SubtaskCountsSurface {
  readonly subtaskCounts: Signal<ReadonlyMap<string, SubtaskCount>>;
}

/**
 * Types the built-in trigger label as a reactive value.
 *
 * popover()'s trigger label is typed as a plain string, but html text
 * bindings accept any reactive value: a computed label re-renders the
 * trigger text on every change (the subtask count).
 */
function reactiveLabel(label: Computed<string>): string {
  return label as unknown as string;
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
 * Todos without children show a muted '-' (React subtasks column parity).
 *
 * @param surface controller surface exposing subtask counts
 * @param todo the parent todo
 * @return a cell template
 */
export function subtasksCell(surface: SubtaskCountsSurface, todo: Todo): TemplateResult {
  const open = signal(false);
  const label = computed(() => {
    const count = surface.subtaskCounts().get(todo._id);
    return count === undefined || count.total === 0 ? '-' : `${count.completed}/${count.total}`;
  });
  return popover({
    open,
    onClose: () => open.set(false),
    label: reactiveLabel(label),
    content: () => subtasksPopoverContent(todo._id),
    placement: 'bottom-start',
    class: 'table-popover',
    triggerClass: 'cell-subtasks table-cell',
  });
}

/** Tag chips shown before the +N overflow chip (React TagDisplay maxTags). */
const TAGS_SHOWN = 3;

/**
 * Renders the compact tag pills inside the tags trigger.
 *
 * Mirrors components/tag_display.tsx at size 'xs' with maxTags 3: pills
 * wrap inside the cell and a '+N' chip carries the remainder.
 *
 * @param tags the todo's tags
 * @return a template of pill chips
 */
function tagChips(tags: readonly string[]): TemplateResult {
  const shown = tags.slice(0, TAGS_SHOWN);
  const remaining = tags.length - shown.length;
  return html`<span class="table-tag-chips">
    ${shown.map((tag) => html`<span class="table-tag-chip">${tag}</span>`)}
    ${
      remaining > 0
        ? html`<span class="table-tag-chip table-tag-chip--more">+${remaining}</span>`
        : ''
    }
  </span>`;
}

/**
 * Tags cell: compact chip trigger opening the tags popover.
 *
 * Untagged todos render the muted 'Add tags...' placeholder, mirroring
 * the React TagsPopover trigger.
 *
 * @param todo the todo whose tags are shown
 * @return a cell template
 */
export function tagsCell(todo: Todo): TemplateResult {
  const open = signal(false);
  const empty = todo.tags.length === 0;
  const triggerClass = empty ? 'cell-tags cell-tags--empty table-cell' : 'cell-tags table-cell';
  return popover({
    open,
    onClose: () => open.set(false),
    label: (empty ? 'Add tags...' : tagChips(todo.tags)) as unknown as string,
    content: () => tagsPopoverContent(todo),
    placement: 'bottom-start',
    class: 'table-popover',
    triggerClass,
  });
}
