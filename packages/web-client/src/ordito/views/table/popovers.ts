/**
 * Per-row tag popover for the ordito table.
 *
 * Subtask behavior lives in `subtask_popover.ts`; this module keeps the
 * tags cell and its compact chip presentation together.
 */

import { html, signal, type TemplateResult } from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

export { subtasksCell, subtasksPopoverContent } from './subtask_popover';
export type { SubtaskCountsSurface } from './subtask_popover';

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

/** Builds the tags popover body for one todo. */
export function tagsPopoverContent(todo: Todo): TemplateResult {
  if (todo.tags.length === 0) {
    return html`<p class="table-popover-note">No tags.</p>`;
  }
  return html`<ul class="table-tag-list">
    ${todo.tags.map((tag) => html`<li>${tag}</li>`)}
  </ul>`;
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
