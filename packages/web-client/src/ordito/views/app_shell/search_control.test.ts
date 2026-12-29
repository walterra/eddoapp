/**
 * Tests for the search popover: opens from the trigger, debounced query,
 * result rendering and selection, Escape dismissal, and the ⌘K shortcut.
 */
import { settle, userEvent } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SearchParams, SearchResponse } from '../../../hooks/use_search_api';
import {
  openSearchPopover,
  searchTrigger,
  wireSearchShortcut,
  type SearchPopoverHandle,
} from './search_control';

const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: vi.fn((key: string) => localStorageMock.store[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageMock.store[key] = value;
  }),
  removeItem: vi.fn((key: string) => {
    delete localStorageMock.store[key];
  }),
  clear: vi.fn(() => {
    localStorageMock.store = {};
  }),
  key: vi.fn(() => null),
  length: 0,
};

/** One canned search result. */
const RESULT = {
  _score: 4.2,
  completed: null,
  context: 'work',
  description: '',
  due: '2026-05-01',
  tags: ['urgent'],
  title: 'Ship the shell',
  todoId: 'todo-1',
};

let searches: SearchParams[];
let selected: string[];
let anchor: HTMLElement;
let handle: SearchPopoverHandle | undefined;
let cleanup: (() => void) | undefined;

/** The canned search response. */
const RESPONSE: SearchResponse = {
  query: '',
  results: [RESULT],
  total: 1,
};

/** Records the search params the runner passes; returns the canned result. */
function recordingSearch(): (params: SearchParams) => Promise<SearchResponse> {
  return async (params: SearchParams): Promise<SearchResponse> => {
    searches.push(params);
    return RESPONSE;
  };
}

/** Opens the popover with the recording search. */
async function openPopover(): Promise<void> {
  handle = openSearchPopover(anchor, {
    onSelectTodo: (id) => selected.push(id),
    search: recordingSearch(),
  });
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('localStorage', localStorageMock);
  localStorageMock.store = {};
  searches = [];
  selected = [];
  handle = undefined;
  cleanup = undefined;
  localStorageMock.setItem(
    'authToken',
    JSON.stringify({ token: 't', username: 'u', expiresIn: '7d' }),
  );
  anchor = document.createElement('button');
  anchor.setAttribute('aria-label', 'Search anchor');
});

afterEach(() => {
  handle?.close();
  handle = undefined;
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = '';
  localStorageMock.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('popover lifecycle', () => {
  it('opens with the query help panel', async () => {
    await openPopover();
    const panel = document.querySelector('[data-testid="search-popover"]');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('Type at least 2 characters to search');
  });

  it('opens single: a second call returns the live handle', async () => {
    await openPopover();
    const again = openSearchPopover(anchor, {
      onSelectTodo: (): void => undefined,
      search: recordingSearch(),
    });
    expect(again.open).toBe(true);
  });

  it('dismisses on Escape', async () => {
    await openPopover();
    anchor.ownerDocument.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await settle();
    expect(handle?.open).toBe(false);
  });
});

describe('searching', () => {
  it('debounces the query and renders results', async () => {
    await openPopover();
    const input = document.querySelector<HTMLInputElement>('input[data-search-input]');
    userEvent.type(input as Element, 'shell');
    await settle();
    expect(searches).toEqual([]);
    await vi.advanceTimersByTimeAsync(400);
    await settle();
    expect(searches).toEqual([{ includeCompleted: false, limit: 15, query: 'shell' }]);
    const panel = document.querySelector('[data-testid="search-popover"]');
    expect(panel?.textContent).toContain('Ship the shell');
    expect(panel?.textContent).toContain('4.2');
  });

  it('does not search below two characters', async () => {
    await openPopover();
    const input = document.querySelector<HTMLInputElement>('input[data-search-input]');
    userEvent.type(input as Element, 'a');
    await vi.advanceTimersByTimeAsync(400);
    await settle();
    expect(searches).toEqual([]);
  });

  it('selecting a result notifies the callback and closes', async () => {
    await openPopover();
    const input = document.querySelector<HTMLInputElement>('input[data-search-input]');
    userEvent.type(input as Element, 'shell');
    await vi.advanceTimersByTimeAsync(400);
    await settle();
    const row = document.querySelector('[data-testid="search-results"] button');
    userEvent.click(row as Element);
    await settle();
    expect(selected).toEqual(['todo-1']);
    expect(document.querySelector('[data-testid="search-popover"]')).toBeNull();
  });
});

describe('trigger and shortcut', () => {
  it('the trigger button opens the popover', async () => {
    const trigger = searchTrigger({
      onSelectTodo: (): void => undefined,
      search: recordingSearch(),
    });
    document.body.append(...trigger.fragment.childNodes);
    await settle();
    const button = document.querySelector('button[aria-label="Search todos"]');
    userEvent.click(button as Element);
    await settle();
    expect(document.querySelector('[data-testid="search-popover"]')).not.toBeNull();
    // Capture the live handle (single-open guard returns it) for teardown.
    handle = openSearchPopover(anchor, { onSelectTodo: (): void => undefined });
  });

  it('⌘K opens the popover at the anchor', async () => {
    cleanup = wireSearchShortcut(() => anchor, {
      onSelectTodo: (): void => undefined,
      search: recordingSearch(),
    });
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }),
    );
    await settle();
    expect(document.querySelector('[data-testid="search-popover"]')).not.toBeNull();
    handle = openSearchPopover(anchor, { onSelectTodo: (): void => undefined });
  });
});
