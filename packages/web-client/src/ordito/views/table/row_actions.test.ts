/**
 * Tests for the row action widgets.
 */
import { clearResourceCache, html } from '@orditojs/core';
import { render, settle, userEvent, type RenderResult } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import {
  buildToggledActive,
  completionToggleButton,
  copyIdButton,
  copyToClipboard,
  rowActionsMenu,
  toggleTimeTracking,
} from './row_actions';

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
    tags: [],
    title: 'todo one',
    version: 'alpha4',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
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

let result: RenderResult | undefined;

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  result = undefined;
});

afterEach(() => {
  result?.dispose();
  clearResourceCache();
  vi.unstubAllGlobals();
});

describe('buildToggledActive', () => {
  it('adds a running entry when starting', () => {
    const active = buildToggledActive(makeTodo());
    expect(Object.values(active)).toEqual([null]);
  });

  it('closes the running entry when stopping', () => {
    const todo = makeTodo({ active: { '2026-12-28T10:00:00.000Z': null } });
    const active = buildToggledActive(todo);
    expect(Object.values(active).every((entry) => entry !== null)).toBe(true);
  });

  it('starts a new entry when all entries are closed', () => {
    const todo = makeTodo({ active: { '2026-12-27T10:00:00.000Z': '2026-12-27T10:05:00.000Z' } });
    const active = buildToggledActive(todo);
    expect(Object.keys(active)).toHaveLength(2);
    expect(Object.values(active).some((entry) => entry === null)).toBe(true);
  });
});

describe('toggleTimeTracking', () => {
  it('writes the toggled active map through the update endpoint', async () => {
    let lastBody: string | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        lastBody = init?.body as string | undefined;
        return jsonResponse(makeTodo());
      }),
    );

    const todo = makeTodo();
    const updated = await toggleTimeTracking(todo);

    expect(updated._id).toBe('todo-1');
    const body = JSON.parse(String(lastBody));
    expect(Object.values(body.active)).toEqual([null]);
  });
});

describe('copyToClipboard', () => {
  it('uses the Clipboard API when available', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await expect(copyToClipboard('abc')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('abc');
  });

  it('falls back to execCommand when the Clipboard API rejects', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: vi.fn(async () => {
          throw new Error('denied');
        }),
      },
    });
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;

    await expect(copyToClipboard('abc')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });
});

describe('completionToggleButton', () => {
  it('completes the todo on click', async () => {
    let lastBody: string | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        lastBody = init?.body as string | undefined;
        return jsonResponse(makeTodo());
      }),
    );
    result = render(() => html`${completionToggleButton(makeTodo())}`);

    await userEvent.click(result.container.querySelector<HTMLElement>('.table-complete')!);
    await settle();

    expect(JSON.parse(String(lastBody)).completed).not.toBeNull();
  });

  it('renders the square icon for pending todos', () => {
    result = render(() => html`${completionToggleButton(makeTodo())}`);
    const svg = result.container.querySelector('.table-complete svg');
    expect(svg).not.toBeNull();
    expect(svg?.querySelector('rect')).not.toBeNull();
    expect(svg?.querySelector('path')).toBeNull();
  });

  it('renders the checked icon for completed todos', () => {
    const done = makeTodo({ completed: '2026-12-27' });
    result = render(() => html`${completionToggleButton(done)}`);
    const svg = result.container.querySelector('.table-complete svg');
    expect(svg).not.toBeNull();
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe('m9 12 2 2 4-4');
    expect(svg?.querySelector('rect')).not.toBeNull();
  });
});

describe('copyIdButton', () => {
  it('copies the id and swaps to the check icon', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    result = render(() => html`${copyIdButton('todo-1')}`);

    const button = result.container.querySelector<HTMLElement>('.table-copy')!;
    const visibleIconPath = (): string | null =>
      button.querySelector('span:not([hidden]) svg path')?.getAttribute('d') ?? null;
    expect(visibleIconPath()).toContain('M4 16c-1.1');
    await userEvent.click(button);
    await settle();
    expect(visibleIconPath()).toBe('M20 6 9 17l-5-5');

    expect(writeText).toHaveBeenCalledWith('todo-1');
  });
});

describe('rowActionsMenu', () => {
  it('confirms and deletes the todo', async () => {
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push(`${init?.method ?? 'GET'} ${String(url)}`);
        return jsonResponse(makeTodo());
      }),
    );
    result = render(() => html`${rowActionsMenu({ todo: makeTodo() })}`);

    await userEvent.click(
      result.container.querySelector<HTMLElement>('.table-actions-cell button')!,
    );
    await settle();

    const deleteItem = [...document.querySelectorAll('[role="menuitem"]')].find((item) =>
      item.textContent?.includes('Delete todo'),
    );
    expect(deleteItem).toBeDefined();
    await userEvent.click(deleteItem!);
    await settle();

    const confirm = [...document.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Delete',
    );
    expect(confirm).toBeDefined();
    await userEvent.click(confirm!);
    await settle();

    expect(requests.some((request) => request.startsWith('DELETE'))).toBe(true);
  });

  it('hides the edit item without an onEdit callback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(makeTodo())),
    );
    result = render(() => html`${rowActionsMenu({ todo: makeTodo() })}`);

    await userEvent.click(
      result.container.querySelector<HTMLElement>('.table-actions-cell button')!,
    );
    await settle();

    const editItem = [...document.querySelectorAll('[role="menuitem"]')].find((item) =>
      item.textContent?.includes('Edit todo'),
    );
    expect(editItem).toBeUndefined();
  });

  it('shows the dependencies item only with an onShowDependencies callback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(makeTodo())),
    );
    const todo = makeTodo();
    const shown: Todo[] = [];
    result = render(
      () =>
        html`${rowActionsMenu({
          todo,
          onShowDependencies: (selected: Todo) => shown.push(selected),
        })}`,
    );

    await userEvent.click(
      result.container.querySelector<HTMLElement>('.table-actions-cell button')!,
    );
    await settle();

    const item = [...document.querySelectorAll('[role="menuitem"]')].find((entry) =>
      entry.textContent?.includes('Show dependencies'),
    );
    expect(item).toBeDefined();
    await userEvent.click(item!);
    await settle();

    expect(shown).toEqual([todo]);
  });

  it('omits the dependencies item without the callback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(makeTodo())),
    );
    result = render(() => html`${rowActionsMenu({ todo: makeTodo() })}`);

    await userEvent.click(
      result.container.querySelector<HTMLElement>('.table-actions-cell button')!,
    );
    await settle();

    const item = [...document.querySelectorAll('[role="menuitem"]')].find((entry) =>
      entry.textContent?.includes('Show dependencies'),
    );
    expect(item).toBeUndefined();
  });
});
