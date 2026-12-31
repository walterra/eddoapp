/**
 * Ordito search popover: the header "Search" trigger and its portalled
 * result panel.
 *
 * Port of the React SearchPopover (src/components/search_popover.tsx):
 * debounced ES|QL search through the shared api functions
 * (hooks/use_search_api), an "include completed" toggle, the ⌘K/Ctrl+K
 * shortcut, and Escape/outside-click dismissal (the popover kit's overlay
 * dismissal). Result rendering lives in search_results_view.ts; the
 * shell wires result selection to the ordito flyout.
 */

import {
  computed,
  effect,
  effectScope,
  html,
  signal,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import { getAuthToken } from '../../../api/http';
import { executeSearchRequest, type SearchResult } from '../../../hooks/use_search_api';
import { iconTemplate } from './icons';
import { MIN_QUERY_LENGTH, paintResults, type ResultsState } from './search_results_view';

/** Debounce window in ms (React parity). */
const DEBOUNCE_MS = 300;

/** Result cap per search (React parity). */
const RESULT_LIMIT = 15;

/** Delay before focusing the input on open (React parity: 100ms). */
const FOCUS_DELAY_MS = 100;

/** Inputs the popover session accepts (tests inject the search call). */
export interface SearchPopoverDeps {
  /** Called with the selected todo id before the popover closes. */
  readonly onSelectTodo: (todoId: string) => void;
  /** Search call; defaults to the ES|QL request. */
  readonly search?: typeof executeSearchRequest;
}

/** A live search popover; {@link close} is idempotent. */
export interface SearchPopoverHandle {
  /** Closes the popover (idempotent). */
  close(): void;
  /** Whether the popover is still open. */
  readonly open: boolean;
  /** The query input, for shortcut focus. */
  readonly input: HTMLInputElement | null;
}

/** The reactive state the session wires together. */
interface SearchSession {
  readonly query: Signal<string>;
  readonly includeCompleted: Signal<boolean>;
  readonly results: Signal<SearchResult[]>;
  readonly error: Signal<string | null>;
  readonly searching: Signal<boolean>;
  readonly runner: SearchRunner;
}

/** Builds the search runner over the popover's signals. */
interface SearchRunner {
  run(query: string, includeCompleted: boolean): Promise<void>;
  readonly clearResults: () => void;
}

/** Creates the runner writing into the reactive result state. */
function createSearchRunner(
  deps: SearchPopoverDeps,
  results: Signal<SearchResult[]>,
  error: Signal<string | null>,
  searching: Signal<boolean>,
): SearchRunner {
  const search = deps.search ?? executeSearchRequest;
  return {
    clearResults: (): void => {
      results.set([]);
      error.set(null);
    },
    async run(query: string, includeCompleted: boolean): Promise<void> {
      const token = getAuthToken();
      if (token === null) {
        error.set('Not authenticated');
        return;
      }
      searching.set(true);
      error.set(null);
      try {
        const data = await search({ query, limit: RESULT_LIMIT, includeCompleted }, token);
        results.set(data.results);
      } catch (err) {
        error.set(err instanceof Error ? err.message : 'Search failed');
      } finally {
        searching.set(false);
      }
    },
  };
}

/** Allocates the session signals plus the runner. */
function createSession(deps: SearchPopoverDeps): SearchSession {
  const query = signal<string>('');
  const includeCompleted = signal<boolean>(false);
  const results = signal<SearchResult[]>([]);
  const error = signal<string | null>(null);
  const searching = signal<boolean>(false);
  return {
    query,
    includeCompleted,
    results,
    error,
    searching,
    runner: createSearchRunner(deps, results, error, searching),
  };
}

/** Builds the popover chrome: search input with clear button + checkbox. */
function panelChrome(
  query: Signal<string>,
  includeCompleted: Signal<boolean>,
  onClearInput: () => void,
): TemplateResult {
  return html`<div class="border-b border-neutral-200 p-3 dark:border-neutral-700">
    <div class="relative">
      <span
        class="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2 text-neutral-500"
        >${iconTemplate('search', 'h-4 w-4')}</span
      >
      <input
        type="text"
        value=${query}
        data-search-input
        placeholder="Search todos... (⌘K)"
        class="block w-full rounded border border-neutral-300 bg-neutral-50 p-2 pl-9 text-sm text-neutral-900 focus:border-blue-500 focus:ring-blue-500 dark:border-neutral-600 dark:bg-neutral-700 dark:text-white"
      />
      <button
        type="button"
        aria-label="Clear search"
        class="absolute top-1/2 right-2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300"
        hidden=${computed(() => (query() === '' ? 'true' : undefined))}
        onclick=${onClearInput}
      >
        ${iconTemplate('close', 'h-4 w-4')}
      </button>
    </div>
    <label class="mt-2 flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400"
      ><input
        type="checkbox"
        class="rounded border-neutral-300 dark:border-neutral-600"
        data-search-include
        onchange=${(event: Event): void =>
          includeCompleted.set((event.target as HTMLInputElement).checked)}
      />Include completed</label
    >
  </div>`;
}

/** Result-count footer shown whenever the current result list is non-empty. */
function resultFooter(results: Signal<SearchResult[]>): TemplateResult {
  return html`<div
    class="border-t border-neutral-200 px-3 py-2 text-xs text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
    hidden=${computed(() => (results().length === 0 ? 'true' : undefined))}
  >
    ${computed(
      () => `${results().length} result${results().length === 1 ? '' : 's'} • Powered by ES|QL`,
    )}
  </div>`;
}

/** Wires the query debounce, the include-completed re-search, and painting. */
function wireSessionEffects(
  session: SearchSession,
  resultsHost: HTMLElement,
  onSelectTodo: (todoId: string) => void,
  close: () => void,
): () => void {
  const { query, includeCompleted, results, error, searching, runner } = session;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = (value: string): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      void runner.run(value, includeCompleted.peek());
    }, DEBOUNCE_MS);
  };
  effect(() => {
    const value = query();
    if (value.length >= MIN_QUERY_LENGTH) schedule(value);
    else runner.clearResults();
  });
  effect(() => {
    includeCompleted();
    if (query.peek().length >= MIN_QUERY_LENGTH) {
      void runner.run(query.peek(), includeCompleted());
    }
  });
  const state: ResultsState = {
    query: (): string => query(),
    results: (): SearchResult[] => results(),
    searching: (): boolean => searching(),
    error: (): string | null => error(),
  };
  effect(() => {
    paintResults(resultsHost, state, (todoId): void => {
      onSelectTodo(todoId);
      query.set('');
      results.set([]);
      error.set(null);
      close();
    });
  });
  return (): void => {
    if (timer !== undefined) clearTimeout(timer);
  };
}

/** Builds the popover content panel with its reactive wiring. */
function searchContent(deps: SearchPopoverDeps, close: () => void): TemplateResult {
  const scope = effectScope();
  let cancelDebounce = (): void => undefined;
  let template: TemplateResult | undefined;
  scope.run(() => {
    const session = createSession(deps);
    const root = html`<div
      class="flex max-h-[32rem] w-96 flex-col"
      data-testid="search-popover"
    ></div>`;
    template = root;
    const panel = root.fragment.firstElementChild as HTMLElement;
    const clearInput = (): void => {
      session.query.set('');
      panel.querySelector<HTMLInputElement>('input[data-search-input]')?.focus();
    };
    const chrome = panelChrome(session.query, session.includeCompleted, clearInput);
    panel.append(...chrome.fragment.childNodes);
    const resultsEl = html`<div class="flex-1 overflow-y-auto" data-testid="search-results"></div>`;
    const resultsHost = resultsEl.fragment.firstElementChild as HTMLElement;
    panel.append(...resultsEl.fragment.childNodes);
    panel.append(...resultFooter(session.results).fragment.childNodes);
    cancelDebounce = wireSessionEffects(session, resultsHost, deps.onSelectTodo, close);
  });
  const owned = template as TemplateResult;
  return {
    fragment: owned.fragment,
    dispose: (): void => {
      cancelDebounce();
      scope.dispose();
      owned.dispose();
    },
  };
}

/** The popover the shell currently has open, if any (single-open guard). */
let activePopover: SearchPopoverHandle | undefined;

/**
 * Opens the search popover anchored under `anchor` (single-open: a second
 * call returns the live handle).
 *
 * @param anchor the trigger element the popover positions against
 * @param deps selection callback and optional search override
 * @return the live popover handle
 */
export function openSearchPopover(anchor: Element, deps: SearchPopoverDeps): SearchPopoverHandle {
  if (activePopover?.open === true) return activePopover;
  let close = (): void => undefined;
  const content = searchContent(deps, (): void => close());
  const overlay = popover({
    anchor,
    content,
    placement: 'bottom-start',
    class:
      'rounded-lg border border-neutral-200 bg-white shadow-lg dark:border-neutral-700 dark:bg-neutral-800',
    dismissOnOutsideClick: true,
    dismissOnEscape: true,
    onDismiss: (): void => close(),
  });
  // The kit's overlay wrapper is position:fixed with z-index auto, so the
  // app's sticky table header (z-index 5) paints over the panel. Raise the
  // wrapper to the kit's dropdown layer (--oc-z-dropdown: 1010).
  (overlay.element as HTMLElement).style.zIndex = 'var(--oc-z-dropdown, 1010)';
  close = (): void => {
    if (overlay.disposed) return;
    overlay.dispose();
    activePopover = undefined;
  };
  const input = overlay.element.querySelector<HTMLInputElement>('input[data-search-input]');
  activePopover = {
    close,
    get open(): boolean {
      return !overlay.disposed;
    },
    input,
  };
  setTimeout(() => input?.focus(), FOCUS_DELAY_MS);
  return activePopover;
}

/**
 * Builds the header search trigger button.
 *
 * @param deps selection callback and optional search override
 * @return the trigger template result
 */
export function searchTrigger(deps: SearchPopoverDeps): TemplateResult {
  // ordito event listeners receive no event object: capture the anchor
  // element through a ref instead of event.currentTarget.
  let anchor: Element | null = null;
  return html`<div>
    <button
      type="button"
      aria-label="Search todos"
      title="Search todos (⌘K)"
      ref=${(el: Element | null): void => {
        anchor = el;
      }}
      class="flex h-8 items-center gap-1.5 rounded-lg px-2 text-neutral-600 transition hover:bg-neutral-100 focus:ring-2 focus:ring-blue-500 dark:text-neutral-400 dark:hover:bg-neutral-700"
      onclick=${(): void => {
        if (anchor !== null) openSearchPopover(anchor, deps);
      }}
    >
      ${iconTemplate('search')}<span class="hidden text-xs sm:inline">Search</span
      ><kbd
        class="hidden items-center gap-0.5 rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-medium text-neutral-500 sm:inline-flex dark:bg-neutral-700 dark:text-neutral-400"
        >⌘K</kbd
      >
    </button>
  </div>`;
}

/**
 * Wires the ⌘K/Ctrl+K shortcut: opens the popover anchored at the current
 * search trigger. Escape dismissal comes from the popover overlay itself.
 *
 * @param getAnchor returns the trigger element to anchor the popover to
 * @param deps selection callback and optional search override
 * @return disposer removing the listener
 */
export function wireSearchShortcut(
  getAnchor: () => Element | null,
  deps: SearchPopoverDeps,
): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
      event.preventDefault();
      const anchor = getAnchor();
      if (anchor !== null) openSearchPopover(anchor, deps);
    }
  };
  document.addEventListener('keydown', onKeyDown);
  return (): void => document.removeEventListener('keydown', onKeyDown);
}
