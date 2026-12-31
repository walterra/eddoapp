/**
 * Blocked-by editor for the ordito flyout.
 *
 * Mirrors the React BlockedByField (components/todo_blocked_by_field.tsx):
 * a list of blocker chips (resolved titles via the keyed todo-by-id
 * resource), an id entry with add, and a search picker popover backed by
 * the same ES|QL search endpoint the React TodoPickerPopover uses. Edits
 * write through the caller's blockedBy signal.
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

import { getAuthToken } from '../../../api/http';
import { executeSearchRequest, type SearchResult } from '../../../hooks/use_search_api';
import { todoByIdResource } from '../../parent_child_resources';
import { attachPopoverDismiss } from '../todo_form/popover_dismiss';

/** Reactive blockedBy editing state for the open todo. */
export interface BlockedByState {
  readonly blockedBy: Signal<string[]>;
  add(blockerId: string): void;
  remove(blockerId: string): void;
}

/** Builds the blockedBy editor state over a caller-owned signal. */
export function createBlockedByState(initial: readonly string[]): BlockedByState {
  const blockedBy = signal<string[]>([...initial]);
  return {
    blockedBy,
    add: (blockerId: string): void => {
      const trimmed = blockerId.trim();
      if (trimmed === '' || blockedBy().includes(trimmed)) return;
      blockedBy.set([...blockedBy(), trimmed]);
    },
    remove: (blockerId: string): void =>
      blockedBy.set(blockedBy().filter((id) => id !== blockerId)),
  };
}

/** One resolved blocker row: title (or "not found"), id, remove button. */
function blockerRow(blockerId: string, onRemove: (id: string) => void): TemplateResult {
  const resource = todoByIdResource(blockerId);
  const title = computed(() => {
    const state = resource();
    if (state.status === 'pending') return 'Loading...';
    return state.data ? state.data.title : 'Todo not found';
  });
  const done = computed(() => (resource.peek().data?.completed ? '✓ completed' : ''));
  return html`<div class="oc-blocked-by__item"
    ><span class="truncate text-sm">${title}</span>
    <span class="text-xs text-green-600 dark:text-green-400">${done}</span>
    <span class="truncate font-mono text-xs text-neutral-400">${blockerId}</span>
    <button
      type="button"
      aria-label="Remove blocker"
      class="oc-btn oc-btn--ghost"
      onclick=${(): void => onRemove(blockerId)}
      >×</button
    ></div>
  </div>`;
}

/** The chip list; re-renders on blockedBy changes. */
function blockerList(
  blockedBy: Computed<string[]>,
  onRemove: (id: string) => void,
): TemplateResult {
  const rows = computed(() => blockedBy().map((id) => blockerRow(id, onRemove)));
  return html`<div class="oc-blocked-by__list mb-2 space-y-2">${rows}</div>`;
}

/** Search result rows inside the picker popover (excluded ids filtered out). */
function pickerRow(result: SearchResult, onSelect: (id: string) => void): TemplateResult {
  return html`<button
    type="button"
    class="oc-tag-suggestion w-full text-left"
    onclick=${(): void => onSelect(result.todoId)}
  >
    ${result.title}
  </button>`;
}

/** Debounced search runner writing results into the given signal. */
function createSearchRunner(
  results: Signal<SearchResult[]>,
  exclude: () => string[],
): (value: string) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (value: string): void => {
    if (timer !== undefined) clearTimeout(timer);
    if (value.trim().length < 2) {
      results.set([]);
      return;
    }
    timer = setTimeout(async (): Promise<void> => {
      const token = getAuthToken();
      if (!token) return;
      try {
        const response = await executeSearchRequest(
          { includeCompleted: true, limit: 10, query: value },
          token,
        );
        results.set(response.results.filter((r) => !exclude().includes(r.todoId)));
      } catch {
        results.set([]);
      }
    }, 200);
  };
}

/** Opens the anchored search picker; picking a result invokes onSelect. */
function openPicker(
  anchor: Element,
  exclude: () => string[],
  onSelect: (id: string) => void,
): void {
  const results = signal<SearchResult[]>([]);
  const pick = (id: string): void => {
    onSelect(id);
  };
  const runSearch = createSearchRunner(results, exclude);

  const rows = computed(() => results().map((result) => pickerRow(result, pick)));
  const content = html`<div class="oc-popover__body w-72 space-y-1 p-2"
    ><input
      class="oc-field__input"
      aria-label="Search todos"
      placeholder="Search todos..."
      oninput=${(event: Event): void => runSearch((event.target as HTMLInputElement).value)}
    />
    <div class="max-h-60 overflow-y-auto">${rows}</div></div>
  </div>`;
  const pop = popover({ anchor, content, placement: 'bottom-start' });
  attachPopoverDismiss(pop.element, (): void => pop.dispose());
}

/** The full blocked-by editor section. */
export function blockedByField(state: BlockedByState, excludeIds: () => string[]): TemplateResult {
  const entry = signal<string>('');
  const add = (): void => {
    if (entry().trim() === '') return;
    state.add(entry());
    entry.set('');
  };

  return html`<div class="oc-field" data-testid="flyout-blocked-by"
    ><label class="oc-field__label">Blocked By</label>
    ${blockerList(
      computed(() => state.blockedBy()),
      state.remove,
    )}
    <div class="flex items-center gap-2"
      ><input
        class="oc-field__input flex-1"
        aria-label="Add blocker ID"
        placeholder="Paste todo ID that blocks this task"
        value="${entry}"
        onkeydown=${(event: KeyboardEvent): void => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          add();
        }}
      />
      <button
        type="button"
        aria-label="Search blockers"
        class="oc-btn"
        onclick=${(event: MouseEvent): void =>
          openPicker(event.currentTarget as Element, excludeIds, (id) => state.add(id))}
        >🔍</button
      >
      <button
        type="button"
        aria-label="Add blocker"
        class="oc-btn"
        disabled=${computed(() => (entry().trim() === '' ? '' : undefined))}
        aria-disabled=${computed(() => (entry().trim() === '' ? 'true' : undefined))}
        onclick=${add}
      >
        ＋
      </button>
    </div>
    <p class="mt-1 text-xs text-neutral-500"
      >Add todo IDs that must complete before this task becomes actionable.</p
    ></div>
  </div>`;
}
