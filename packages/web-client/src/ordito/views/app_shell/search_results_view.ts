/**
 * Search results rendering for the app-shell search popover.
 *
 * Port of the React search result list (src/components/search_popover_content.tsx):
 * the spinner, error, empty-query help, no-results, and result row states.
 * Styling keeps the React tailwind classes; the flowbite Spinner becomes a
 * plain CSS spinner.
 */

import { html, type TemplateResult } from '@orditojs/core';

import { format } from 'date-fns';

import type { SearchResult } from '../../../hooks/use_search_api';

/** Minimum query length before a search runs (React parity). */
export const MIN_QUERY_LENGTH = 2;

/** Reactive state snapshot the results painter reads. */
export interface ResultsState {
  readonly query: () => string;
  readonly results: () => SearchResult[];
  readonly searching: () => boolean;
  readonly error: () => string | null;
}

/** Formats a due date as dd.MM.yyyy, or null. */
function formatDueDate(due: string | null): string | null {
  return due === null ? null : format(new Date(due), 'dd.MM.yyyy');
}

/** The tag summary line: first two tags plus ellipsis, or ''. */
function tagSummary(result: SearchResult): string {
  if (result.tags === null || result.tags.length === 0) return '';
  return `${result.tags.slice(0, 2).join(', ')}${result.tags.length > 2 ? '...' : ''}`;
}

/** Builds one result row (React parity: SearchResultItem). */
function resultRow(result: SearchResult, onSelect: (todoId: string) => void): TemplateResult {
  const completed = result.completed !== null;
  const dueDate = formatDueDate(result.due);
  const tags = tagSummary(result);
  return html`<button
    type="button"
    class="w-full rounded px-3 py-2 text-left transition hover:bg-neutral-100 focus:ring-2 focus:ring-blue-500 focus:outline-none dark:hover:bg-neutral-700"
    onclick=${(): void => onSelect(result.todoId)}
  >
    <div class="flex items-start gap-2">
      <div class="min-w-0 flex-1">
        <div
          class=${
            completed
              ? 'truncate text-sm font-medium text-neutral-500 line-through dark:text-neutral-400'
              : 'truncate text-sm font-medium text-neutral-900 dark:text-white'
          }
        >
          ${result.title}
        </div>
        <div class="mt-0.5 flex flex-wrap items-center gap-2">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">${result.context}</span>${
            dueDate === null
              ? ''
              : html`<span class="text-xs text-neutral-500 dark:text-neutral-400"
                  >Due ${dueDate}</span
                >`
          }${
            tags === ''
              ? ''
              : html`<span class="text-primary-600 dark:text-primary-400 text-xs">${tags}</span>`
          }
        </div>
      </div>
      >
      <div class="text-xs whitespace-nowrap text-neutral-400 dark:text-neutral-500">
        ${result._score.toFixed(1)}
      </div>
    </div>
  </button>`;
}

/** The empty-query help panel (React parity: QuerySyntaxHelp). */
function queryHelp(): TemplateResult {
  return html`<div class="px-3 py-4 text-sm text-neutral-500 dark:text-neutral-400">
    <div class="mb-3 text-center">Type at least 2 characters to search</div>
    <div class="space-y-1 border-t border-neutral-200 pt-3 text-xs dark:border-neutral-700">
      <div class="font-medium text-neutral-600 dark:text-neutral-300">Query syntax:</div>
      <div>
        <code class="text-primary-600 dark:text-primary-400">tag:value</code> - Filter by tag
      </div>
      <div>
        <code class="text-primary-600 dark:text-primary-400">context:value</code> - Filter by
        context
      </div>
      <div>
        <code class="text-primary-600 dark:text-primary-400">completed:false</code> - Only pending
      </div>
      <div>
        <code class="text-primary-600 dark:text-primary-400">due:overdue</code> - Overdue todos
      </div>
    </div>
  </div>`;
}

/** The searching spinner (plain CSS, React parity: flowbite Spinner). */
function spinner(): TemplateResult {
  return html`<div class="flex items-center justify-center py-8">
    <div
      class="h-6 w-6 animate-spin rounded-full border-2 border-neutral-300 border-t-blue-600 dark:border-neutral-600 dark:border-t-blue-400"
    ></div>
  </div>`;
}

/**
 * Paints one state of the results list into the container.
 *
 * @param container the results container element
 * @param state reactive snapshot (query, results, searching, error)
 * @param onSelect result-row selection callback
 */
export function paintResults(
  container: HTMLElement,
  state: ResultsState,
  onSelect: (todoId: string) => void,
): void {
  container.replaceChildren();
  const append = (template: TemplateResult): void => {
    container.append(...template.fragment.childNodes);
  };
  if (state.searching()) {
    append(spinner());
    return;
  }
  if (state.error() !== null) {
    append(
      html`<div class="px-3 py-4 text-sm text-red-600 dark:text-red-400">${state.error()}</div>`,
    );
    return;
  }
  if (state.query().length < MIN_QUERY_LENGTH) {
    append(queryHelp());
    return;
  }
  if (state.results().length === 0) {
    append(
      html`<div class="px-3 py-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
        No results found for "${state.query()}"
      </div>`,
    );
    return;
  }
  const list = html`<div class="py-2"></div>`;
  const listEl = list.fragment.firstElementChild as HTMLElement;
  for (const result of state.results()) {
    listEl.append(...resultRow(result, onSelect).fragment.childNodes);
  }
  list.dispose();
  container.append(...list.fragment.childNodes);
}
