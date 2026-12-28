/**
 * Tests for the inline-editable title and due cells.
 */
import { html } from '@orditojs/core';
import { render, settle, userEvent, type RenderResult } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { editableDueCell, editableTitleCell } from './editable_cells';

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

let result: RenderResult | undefined;

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  result = undefined;
});

afterEach(() => {
  result?.dispose();
  vi.unstubAllGlobals();
});

function editInput(container: Element): HTMLInputElement {
  return container.querySelector<HTMLInputElement>('.table-edit')!;
}

function isHidden(el: Element | null): boolean {
  return el?.className.includes('table-cell-hidden') ?? true;
}

describe('editableTitleCell', () => {
  it('enters edit mode on double click and saves on Enter', async () => {
    let lastBody: string | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        lastBody = init?.body as string | undefined;
        return jsonResponse(makeTodo());
      }),
    );
    result = render(() => html`${editableTitleCell(makeTodo())}`);

    const display = result.container.querySelector<HTMLElement>('.cell-title')!;
    expect(isHidden(editInput(result.container))).toBe(true);

    display.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(isHidden(editInput(result.container))).toBe(false);

    await userEvent.type(editInput(result.container), ' renamed');
    editInput(result.container).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await settle();

    expect(JSON.parse(String(lastBody)).title).toBe('todo one renamed');
    expect(isHidden(editInput(result.container))).toBe(true);
  });

  it('cancels on Escape without writing', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeTodo()));
    vi.stubGlobal('fetch', fetchMock);
    result = render(() => html`${editableTitleCell(makeTodo())}`);

    result.container
      .querySelector<HTMLElement>('.cell-title')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    await userEvent.type(editInput(result.container), 'x');
    editInput(result.container).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.container.querySelector('.cell-title')?.textContent?.trim()).toBe('todo one');
  });

  it('ignores empty saves', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeTodo()));
    vi.stubGlobal('fetch', fetchMock);
    result = render(() => html`${editableTitleCell(makeTodo())}`);

    result.container
      .querySelector<HTMLElement>('.cell-title')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    await userEvent.clear(editInput(result.container));
    editInput(result.container).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('editableTitleCell scheduled time', () => {
  function scheduledTodo(overrides: Partial<Todo> = {}): Todo {
    return makeTodo({
      scheduledTime: '09:30',
      scheduledTimeZone: null,
      ...overrides,
    });
  }

  function timeInput(container: Element): HTMLInputElement {
    return container.querySelector<HTMLInputElement>('input[type="time"]')!;
  }

  it('shows the scheduled-time prefix and edits it on double click', async () => {
    let lastBody: string | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        lastBody = init?.body as string | undefined;
        return jsonResponse(makeTodo());
      }),
    );
    result = render(() =>
      html`${editableTitleCell(scheduledTodo(), { timeZone: 'UTC' })}`,
    );

    const prefix = result.container.querySelector<HTMLElement>('.table-scheduled-time')!;
    expect(prefix.textContent?.trim()).toBe('09:30');
    expect(prefix.getAttribute('title')).toBe('Scheduled in UTC');
    expect(isHidden(timeInput(result.container))).toBe(true);

    prefix.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(timeInput(result.container).getAttribute('type')).toBe('time');
    expect(timeInput(result.container).value).toBe('09:30');

    const input = timeInput(result.container);
    input.value = '10:00';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();

    const body = JSON.parse(String(lastBody));
    expect(body.scheduledTime).toBe('10:00');
    expect(body.scheduledTimeZone).toBe('UTC');
    expect(body.title).toBe('todo one');
  });

  it('clears the scheduled time on an empty draft', async () => {
    let lastBody: string | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        lastBody = init?.body as string | undefined;
        return jsonResponse(makeTodo());
      }),
    );
    result = render(() => html`${editableTitleCell(scheduledTodo(), { timeZone: 'UTC' })}`);

    result.container
      .querySelector<HTMLElement>('.table-scheduled-time')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();

    const input = timeInput(result.container);
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await settle();

    const body = JSON.parse(String(lastBody));
    expect(body.scheduledTime).toBeNull();
    expect(body.scheduledTimeZone).toBeNull();
  });

  it('skips the write when the time did not change', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeTodo()));
    vi.stubGlobal('fetch', fetchMock);
    result = render(() => html`${editableTitleCell(scheduledTodo(), { timeZone: 'UTC' })}`);

    result.container
      .querySelector<HTMLElement>('.table-scheduled-time')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    timeInput(result.container).dispatchEvent(new FocusEvent('blur'));
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renders no prefix for todos without a scheduled time', () => {
    result = render(() => html`${editableTitleCell(makeTodo())}`);
    expect(result.container.querySelector('.table-scheduled-time')).toBeNull();
  });
});

describe('editableDueCell', () => {
  it('saves a changed due date on blur', async () => {
    let lastBody: string | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        lastBody = init?.body as string | undefined;
        return jsonResponse(makeTodo());
      }),
    );
    result = render(() => html`${editableDueCell(makeTodo())}`);

    result.container
      .querySelector<HTMLElement>('.cell-due')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();

    const input = editInput(result.container);
    input.value = '2027-01-15';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new FocusEvent('blur'));
    await settle();

    expect(JSON.parse(String(lastBody)).due).toBe('2027-01-15');
  });

  it('skips the write when the date did not change', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeTodo()));
    vi.stubGlobal('fetch', fetchMock);
    result = render(() => html`${editableDueCell(makeTodo())}`);

    result.container
      .querySelector<HTMLElement>('.cell-due')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    editInput(result.container).dispatchEvent(new FocusEvent('blur'));
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
