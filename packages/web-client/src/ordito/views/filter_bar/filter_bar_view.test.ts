/**
 * Tests for the mounted filter-bar view: rendering, dropdown interaction,
 * period navigation (clicks and arrow keys), suggestion lists from the
 * tag/context resources, preference hydration on mount, and the add-todo
 * trigger calling the popover opener.
 */
import { settle, userEvent, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TodoFormPopoverOptions } from '../todo_form/todo_form_popover';
import { createFilterBarState, filterBar, resetFilterBarState } from './filter_bar_state';
import { mountFilterBar } from './filter_bar_view';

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

/** Mocked server: profile prefs, tag/context aggregations, PUT capture. */
function mockApi(options: {
  profile?: Record<string, unknown>;
  tags?: string[];
  contexts?: string[];
}) {
  const putBodies: Record<string, unknown>[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === 'PUT') {
      putBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return jsonResponse({});
    }
    if (url.endsWith('/api/users/profile')) {
      return jsonResponse({ preferences: options.profile ?? {} });
    }
    if (url.endsWith('/api/todos/tags')) return jsonResponse({ tags: options.tags ?? [] });
    if (url.endsWith('/api/todos/contexts')) {
      return jsonResponse({ contexts: options.contexts ?? [] });
    }
    return new Response(null, { status: 204 });
  });
  return { fetchMock, putBodies };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Finds a dropdown trigger by its visible label text. */
function findTrigger(label: string): HTMLButtonElement {
  const triggers = Array.from(container.querySelectorAll<HTMLButtonElement>('.ob-filter__trigger'));
  const match = triggers.find((trigger) => trigger.textContent?.includes(label));
  if (!match) throw new Error(`no filter trigger labelled "${label}"`);
  return match;
}

/** Opens the dropdown whose trigger shows `label`. */
async function openDropdown(label: string): Promise<void> {
  userEvent.click(findTrigger(label));
  await settle();
}

let container: HTMLElement;
let dispose: (() => void) | undefined;

function mountBar(options: Parameters<typeof mockApi>[0], state = filterBar): void {
  const { fetchMock } = mockApi(options);
  vi.stubGlobal('fetch', fetchMock);
  dispose = mountFilterBar(container, { state });
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  resetFilterBarState();
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  container.remove();
});

describe('mount', () => {
  it('renders the bar with filters, navigation, and settings', async () => {
    mountBar({});
    await settle();
    expect(container.querySelector('.ob-filter-bar')).not.toBeNull();
    expect(container.querySelector('.ob-add-todo')).not.toBeNull();
    expect(container.querySelector('.ob-period-nav')).not.toBeNull();
    expect(container.querySelector('.ob-view-mode')).not.toBeNull();
    expect(container.querySelectorAll('.ob-filter').length).toBeGreaterThanOrEqual(5);
  });

  it('hydrates signals from stored preferences', async () => {
    mountBar({ profile: { selectedStatus: 'completed', viewMode: 'kanban', selectedTags: ['x'] } });
    await settle();
    await waitFor(() => filterBar.status() === 'completed');
    expect(filterBar.viewMode()).toBe('kanban');
    expect(filterBar.selectedTags()).toEqual(['x']);
  });

  it('teardown cancels pending writes and clears the container', async () => {
    mountBar({});
    await settle();
    dispose?.();
    dispose = undefined;
    expect(container.children.length).toBe(0);
  });
});

describe('status filter interaction', () => {
  it('opens the dropdown and selects an option', async () => {
    mountBar({});
    await settle();
    await openDropdown('All');
    const option = container.querySelector<HTMLButtonElement>(
      '.ob-filter__option[data-value="completed"]',
    )!;
    userEvent.click(option);
    await settle();
    expect(filterBar.status()).toBe('completed');
    expect(option.getAttribute('aria-pressed')).toBe('true');
    expect(findTrigger('Completed')).not.toBeNull();
  });
});

describe('period navigation', () => {
  it('shifts the anchor via prev/next and resets via the label', async () => {
    mountBar({});
    await settle();
    const before = filterBar.currentDate();
    userEvent.click(container.querySelector('.ob-period-nav__next')!);
    await settle();
    expect(filterBar.currentDate().getTime()).toBeGreaterThan(before.getTime());
    userEvent.click(container.querySelector('.ob-period-nav__prev')!);
    await settle();
    expect(filterBar.currentDate().getTime()).toBe(before.getTime());
    userEvent.click(container.querySelector('.ob-period-nav__label')!);
    await settle();
    expect(filterBar.currentDate().getTime()).toBeGreaterThanOrEqual(before.getTime());
  });

  it('navigates with the arrow keys and ignores typing targets', async () => {
    mountBar({});
    await settle();
    const before = filterBar.currentDate();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await settle();
    expect(filterBar.currentDate().getTime()).toBeGreaterThan(before.getTime());
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    const next = filterBar.currentDate();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await settle();
    expect(filterBar.currentDate().getTime()).toBe(next.getTime());
    input.remove();
  });

  it('hides navigation for all-time', async () => {
    mountBar({});
    await settle();
    await openDropdown('Week');
    userEvent.click(
      container.querySelector<HTMLButtonElement>('.ob-filter__option[data-value="all-time"]')!,
    );
    await settle();
    expect(filterBar.timeRange()).toEqual({ type: 'all-time' });
    expect(container.querySelector('.ob-period-nav')!.hasAttribute('hidden')).toBe(true);
  });
});

describe('tag and context suggestions', () => {
  it('lists suggestions and toggles selections', async () => {
    mountBar({ tags: ['errand', 'home'], contexts: ['work', 'private'] });
    await settle();
    await waitFor(() => container.querySelector('[data-tag="errand"]') !== null);
    await openDropdown('Tags');
    userEvent.click(
      container.querySelector<HTMLButtonElement>('.ob-tag-option[data-tag="errand"]')!,
    );
    await settle();
    expect(filterBar.selectedTags()).toEqual(['errand']);
    await openDropdown('Context');
    userEvent.click(
      container.querySelector<HTMLButtonElement>('.ob-context-option[data-context="work"]')!,
    );
    await settle();
    expect(filterBar.selectedContexts()).toEqual(['work']);
  });
});

describe('add-todo trigger', () => {
  it('calls the popover opener with the button as anchor', async () => {
    const openPopover = vi.fn((_options: TodoFormPopoverOptions) => ({
      close: () => undefined,
      open: true,
      element: null,
      form: undefined,
    }));
    const state = createFilterBarState();
    const { fetchMock } = mockApi({});
    vi.stubGlobal('fetch', fetchMock);
    dispose = mountFilterBar(container, { state, openPopover });
    await settle();
    userEvent.click(container.querySelector('.ob-add-todo')!);
    await settle();
    expect(openPopover).toHaveBeenCalledTimes(1);
    expect(openPopover.mock.calls[0]![0].anchor).toBe(container.querySelector('.ob-add-todo'));
  });
});
