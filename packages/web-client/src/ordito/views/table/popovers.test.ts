/**
 * Tests for the row popovers (kit trigger-mode popovers).
 */
import { clearResourceCache, html, signal } from '@orditojs/core';
import { render, settle, userEvent, waitFor, type RenderResult } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import {
  subtasksCell,
  subtasksPopoverContent,
  tagsCell,
  tagsPopoverContent,
  type SubtaskCountsSurface,
} from './popovers';

function makeTodo(overrides: Partial<Todo> = {}): Todo {
  return {
    _id: 'todo-1',
    _rev: '1-abc',
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: '2026-12-28',
    link: null,
    repeat: null,
    tags: ['urgent', 'gtd:next'],
    title: 'todo one',
    version: 'alpha4',
    ...overrides,
  };
}

function makeChild(id: string, parentId: string, title: string): Todo {
  return { ...makeTodo({ _id: id, title, parentId }) };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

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

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  clearResourceCache();
  vi.unstubAllGlobals();
});

function countsSurface(map: ReadonlyMap<string, { total: number; completed: number }>) {
  return { subtaskCounts: signal(map) } satisfies SubtaskCountsSurface;
}

describe('tagsCell', () => {
  let result: RenderResult | undefined;

  it('opens the tags popover from the trigger and closes on Escape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: [] })),
    );
    result = render(() => html`${tagsCell(makeTodo())}`);

    await userEvent.click(result.container.querySelector<HTMLElement>('.cell-tags')!);
    await settle();

    const overlay = document.querySelector('[data-o-overlay]');
    expect(overlay?.textContent).toContain('urgent');
    expect(overlay?.textContent).toContain('gtd:next');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(document.querySelector('[data-o-overlay]')).toBeNull();
  });

  it('dismisses on a click outside the popover', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: [] })),
    );
    result = render(() => html`${tagsCell(makeTodo())}`);

    await userEvent.click(result.container.querySelector<HTMLElement>('.cell-tags')!);
    await settle();
    expect(document.querySelector('[data-o-overlay]')).not.toBeNull();

    document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await settle();
    expect(document.querySelector('[data-o-overlay]')).toBeNull();
  });

  it('renders the empty note for tagless todos', () => {
    result = render(() => html`${tagsPopoverContent(makeTodo({ tags: [] }))}`);
    expect(result.container.textContent).toContain('No tags.');
  });

  it('renders one chip per tag inside the trigger', () => {
    result = render(() => html`${tagsCell(makeTodo())}`);
    const chips = [...result.container.querySelectorAll('.table-tag-chip')];
    expect(chips).toHaveLength(2);
    expect(chips.map((chip) => chip.textContent)).toEqual(['urgent', 'gtd:next']);
    expect(result.container.querySelector('.table-tag-chip--more')).toBeNull();
  });

  it('shows three chips plus a +N overflow chip for many tags', () => {
    const tags = ['a', 'b', 'c', 'd', 'e'];
    result = render(() => html`${tagsCell(makeTodo({ tags }))}`);
    const chips = [...result.container.querySelectorAll('.table-tag-chip')];
    expect(chips).toHaveLength(4);
    expect(result.container.querySelector('.table-tag-chip--more')?.textContent).toBe('+2');
  });

  it('marks the tagless trigger with the placeholder class', () => {
    result = render(() => html`${tagsCell(makeTodo({ tags: [] }))}`);
    const trigger = result.container.querySelector<HTMLElement>('.cell-tags')!;
    expect(trigger.classList.contains('cell-tags--empty')).toBe(true);
    expect(trigger.textContent).toContain('Add tags...');
  });
});

describe('subtasksCell', () => {
  let result: RenderResult | undefined;

  it('shows the count from the surface and lists children when opened', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: [makeChild('c1', 'todo-1', 'child one')] })),
    );
    const surface = countsSurface(new Map([['todo-1', { total: 1, completed: 0 }]]));
    result = render(() => html`${subtasksCell(surface, makeTodo())}`);

    expect(result.container.querySelector('.cell-subtasks')?.textContent?.trim()).toBe('0/1');

    await userEvent.click(result.container.querySelector<HTMLElement>('.cell-subtasks')!);
    await settle();
    await waitFor(() =>
      document.querySelector('[data-o-overlay]')?.textContent?.includes('child one'),
    );

    expect(document.querySelector('[data-o-overlay]')?.textContent).toContain('child one');
  });

  it('reopens the popover after dismissal (content factory)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: [makeChild('c1', 'todo-1', 'child one')] })),
    );
    const surface = countsSurface(new Map([['todo-1', { total: 1, completed: 1 }]]));
    result = render(() => html`${subtasksCell(surface, makeTodo())}`);
    const trigger = result.container.querySelector<HTMLElement>('.cell-subtasks')!;

    await userEvent.click(trigger);
    await settle();
    expect(document.querySelector('[data-o-overlay]')).not.toBeNull();

    await userEvent.click(trigger);
    await settle();
    await waitFor(() =>
      document.querySelector('[data-o-overlay]')?.textContent?.includes('child one'),
    );
    expect(document.querySelector('[data-o-overlay]')).not.toBeNull();
  });

  it('fetches children for the popover body', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        todos: [makeChild('c1', 'p', 'child one'), makeChild('c2', 'p', 'child two')],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    result = render(() => html`${subtasksPopoverContent('p')}`);
    await waitFor(() => result?.container.textContent.includes('child one'));

    expect(result.container.textContent).toContain('child one');
    expect(result.container.textContent).toContain('child two');
  });

  it('shows a dash when the count is zero of zero', () => {
    const surface = countsSurface(new Map([['todo-1', { total: 0, completed: 0 }]]));
    result = render(() => html`${subtasksCell(surface, makeTodo())}`);
    expect(result.container.querySelector('.cell-subtasks')?.textContent?.trim()).toBe('-');
  });

  it('shows an empty note when the todo has no children', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ todos: [] })),
    );
    result = render(() => html`${subtasksPopoverContent('p')}`);
    await waitFor(() => result?.container.textContent.includes('No subtasks.'));

    expect(result.container.textContent).toContain('No subtasks.');
  });
});
