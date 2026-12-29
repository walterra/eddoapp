/**
 * Read-only (view mode) field rendering for the ordito flyout.
 *
 * Port of the React TodoViewFields (components/todo_view_fields.tsx) and
 * its BlockedByView: title + status + context + created date, parent link,
 * blocked-by list, markdown description, due/scheduled/repeat grid, tags,
 * subtasks, notes, link, external id, metadata, time tracking, completed.
 * Related-todo links (parent, blockers, subtasks) open the flyout through
 * the flyout singleton.
 */

import { computed, html, type TemplateResult } from '@orditojs/core';

import {
  formatScheduledTimeForTimeZone,
  getActiveDuration,
  getFormattedDuration,
} from '@eddo/core-client';
import type { Todo } from '@eddo/core-shared';

import { markdownView } from '../../markdown_view';
import { parentTodoResource, todoByIdResource } from '../../parent_child_resources';
import { filterBar } from '../filter_bar/filter_bar_state';

import { notesSection } from './flyout_notes';
import { flyout } from './flyout_state';
import { subtaskList } from './flyout_subtasks';

/** Label styling for field headers. */
const LABEL_CLASS =
  'text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide';

/** Dash placeholder for empty values. */
const EMPTY = '—';

/** One label + content row. */
function fieldRow(label: string, content: unknown): TemplateResult {
  return html`<div>
    <div class=${LABEL_CLASS}>${label}</div>
    <div class="mt-1 text-sm text-neutral-900 dark:text-white">${content}</div>
  </div>`;
}

/** Formats the todo id (creation timestamp) as a short date. */
function formatCreatedDate(id: string): string {
  return new Date(id).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** A clickable related-todo row that opens it in the flyout. */
function relatedRow(resource: () => { data?: Todo } | undefined, label: unknown): TemplateResult {
  return html`<button
    type="button"
    class="w-full text-left text-sm"
    onclick=${(): void => {
      const todo = resource()?.data;
      if (todo) flyout.openTodo(todo);
    }}
  >
    ${label}
  </button>`;
}

/** Title block: heading, status badge, context, created date. */
function titleBlock(todo: Todo): TemplateResult {
  const badgeClass = computed(() =>
    todo.completed === null ? 'oc-badge oc-badge--open' : 'oc-badge oc-badge--done',
  );
  const badge = computed(() => (todo.completed === null ? 'Open' : 'Completed'));
  return html`<div
    ><h2 class="text-lg font-semibold text-neutral-900 dark:text-white">${todo.title}</h2>
    <div class="mt-2 flex items-center gap-3"
      ><span class=${badgeClass}>${badge}</span>
      <span class="text-sm text-neutral-500">${todo.context}</span>
      <span class="text-neutral-300">•</span>
      <span class="text-sm text-neutral-500">${formatCreatedDate(todo._id)}</span></div
    ></div>
  </div>`;
}

/** Parent todo link; renders an empty slot without a parent. */
function parentLink(todo: Todo): TemplateResult {
  const parentId = computed(() => todo.parentId ?? '');
  const resource = computed(() => (parentId() === '' ? undefined : parentTodoResource(parentId())));
  const title = computed(() => resource()?.().data?.title ?? 'Loading...');
  const empty = computed(() => (parentId() === '' ? 'true' : undefined));
  return html`<div hidden="${empty}"
    ><div class=${LABEL_CLASS}>Parent Todo</div>
    <div class="mt-1"
      >${relatedRow(() => resource()?.(), title)}</div
    ></div>
  </div>`;
}

/** Blocked-by rows: completion mark, title, id — click opens the blocker. */
function blockedByList(todo: Todo): TemplateResult {
  const blockerIds = computed(() => todo.blockedBy ?? []);
  const empty = computed(() => (blockerIds().length === 0 ? 'true' : undefined));
  const rows = computed(() =>
    blockerIds().map((blockerId) => {
      const resource = todoByIdResource(blockerId);
      const title = computed(() => {
        const state = resource();
        if (state.status === 'pending') return 'Loading...';
        return state.data ? state.data.title : 'Todo not found';
      });
      const done = computed(() =>
        resource.peek().data?.completed !== null && resource.peek().data !== undefined ? '✓' : '○',
      );
      return relatedRow(
        () => resource(),
        html`<span class="flex items-center gap-2"
          ><span>${done}</span> <span>${title}</span>
          <span class="font-mono text-xs text-neutral-400">${blockerId}</span></span
        >`,
      );
    }),
  );
  const label = computed(
    () => `Blocked By (${blockerIds().length} task${blockerIds().length === 1 ? '' : 's'})`,
  );
  return html`<div hidden="${empty}"
    ><div class=${LABEL_CLASS}>${label}</div>
    <div class="mt-2 space-y-1">${rows}</div></div>
  </div>`;
}

/**
 * Markdown description block.
 *
 * A reactive slot stringifies a lone TemplateResult to "[object Object]";
 * embedded templates must be interpolated as an array, whose items the
 * runtime inserts as nodes (@orditojs/core template binding rules).
 */
function descriptionBlock(todo: Todo): TemplateResult {
  const description = computed<readonly (TemplateResult | string)[]>(() =>
    todo.description.trim() === '' ? [EMPTY] : [markdownView(todo.description)],
  );
  return html`<div
    ><div class=${LABEL_CLASS}>Description</div>
    <div
      class="mt-2 rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-600 dark:bg-neutral-900/50"
    >
      ${description}</div
    ></div>
  </div>`;
}

/** Scheduled-time display line, converted into the user's zone. */
function scheduledTimeText(todo: Todo): string {
  if (!todo.scheduledTime) return EMPTY;
  const display = formatScheduledTimeForTimeZone(
    todo.due,
    todo.scheduledTime,
    todo.scheduledTimeZone ?? null,
    filterBar.timeZone.peek(),
  );
  const offset = display.dayOffset === 0 ? '' : display.dayOffset > 0 ? ' (+1 day)' : ' (-1 day)';
  return `${display.time}${offset} ${display.timeZone}`;
}

/** Repeat display line. */
function repeatText(todo: Todo): string {
  if (todo.repeat === null) return EMPTY;
  return `Every ${todo.repeat} day${todo.repeat === 1 ? '' : 's'}`;
}

/** Time-tracking entries with computed durations. */
function timeTrackingBlock(todo: Todo): TemplateResult {
  const empty = computed(() => (Object.keys(todo.active ?? {}).length === 0 ? 'true' : undefined));
  const entries = computed(() =>
    Object.entries(todo.active ?? {}).map(([from, to]) => {
      let duration = 'n/a';
      try {
        const value = getActiveDuration({ [from]: to });
        if (Number.isFinite(value) && value >= 0) duration = getFormattedDuration(value) || 'n/a';
      } catch {
        duration = 'n/a';
      }
      return html`<div class="font-mono text-xs">${from} → ${to ?? '…'} (${duration})</div>`;
    }),
  );
  return html`<div hidden="${empty}"
    ><div class=${LABEL_CLASS}>Time Tracking</div>
    <div class="mt-1">${entries}</div></div></div>`;
}

/** Tags row as chips; dash when empty. */
function tagsRow(todo: Todo): TemplateResult {
  const content = computed(() =>
    todo.tags.length === 0
      ? EMPTY
      : todo.tags.map((tag) => html`<span class="oc-tag">${tag}</span>`),
  );
  return fieldRow('Tags', content);
}

/** Link row; the anchor travels in an array slot (see descriptionBlock). */
function linkRow(todo: Todo): TemplateResult {
  const content = computed<readonly (TemplateResult | string)[]>(() =>
    todo.link
      ? [
          html`<a class="oc-link break-all" href=${todo.link} rel="noreferrer" target="_blank"
            >${todo.link}</a
          >`,
        ]
      : [EMPTY],
  );
  return fieldRow('Link', content);
}

/** Metadata key/value rows. */
function metadataRow(todo: Todo): TemplateResult {
  const content = computed(() => {
    const metadata = todo.metadata ?? {};
    const keys = Object.keys(metadata);
    if (keys.length === 0) return EMPTY;
    return keys.map((key) => {
      const value = metadata[key];
      const text = Array.isArray(value) ? value.join(', ') : String(value);
      return html`<div class="font-mono text-xs">${key}: ${text}</div>`;
    });
  });
  return fieldRow('Metadata', content);
}

/** Completed timestamp row. */
function completedRow(todo: Todo): TemplateResult {
  const content = computed(() =>
    todo.completed ? new Date(todo.completed).toLocaleString() : EMPTY,
  );
  return fieldRow('Completed', content);
}

/** Assembles every read-only field for the loaded todo. */
export function todoViewFields(todo: Todo): TemplateResult {
  return html`<div class="flex flex-col gap-6" data-testid="flyout-view-fields"
    >${titleBlock(todo)} ${parentLink(todo)} ${blockedByList(todo)} ${descriptionBlock(todo)}
    <div class="grid grid-cols-2 gap-4"
      >${fieldRow('Due Date', todo.due || EMPTY)}
      ${fieldRow(
        'Scheduled Time',
        computed(() => scheduledTimeText(todo)),
      )}
      ${fieldRow(
        'Repeat',
        computed(() => repeatText(todo)),
      )}</div>
    ${tagsRow(todo)} ${subtaskList(todo._id)} ${notesSection(todo)} ${linkRow(todo)}
    ${fieldRow(
      'External ID',
      computed(() => todo.externalId ?? EMPTY),
    )} ${metadataRow(todo)}
    ${timeTrackingBlock(todo)}
    <div class="border-t border-neutral-200 pt-4 dark:border-neutral-700"
      >${completedRow(todo)}</div
    ></div>
  </div>`;
}
