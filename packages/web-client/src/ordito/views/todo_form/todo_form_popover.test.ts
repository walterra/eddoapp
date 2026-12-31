/**
 * Tests for the anchored add-todo popover: portal + anchor positioning via
 * the ui-components popover, outside-click/Escape/cancel dismissal, title
 * autofocus on open, and close-with-callbacks on successful submit.
 */
import { clearResourceCache } from '@orditojs/core';
import { settle, userEvent, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { openTodoFormPopover, type TodoFormPopoverHandle } from './todo_form_popover';

/** Minimal localStorage mock; http.ts reads the auth token from it. */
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const createdTodo: Todo = {
  _id: 't1',
  _rev: '1-abc',
  active: {},
  completed: null,
  context: 'private',
  description: '',
  due: '2026-12-28',
  link: null,
  parentId: null,
  repeat: null,
  scheduledTime: null,
  scheduledTimeZone: null,
  tags: [],
  title: 'Buy milk',
  version: 'alpha4',
};

let anchor: HTMLElement;
const openHandles: TodoFormPopoverHandle[] = [];

function open(
  options: Partial<Parameters<typeof openTodoFormPopover>[0]> = {},
): TodoFormPopoverHandle {
  const handle = openTodoFormPopover({ anchor, ...options });
  openHandles.push(handle);
  return handle;
}

/** The positioned overlay wrapper (the kit's oc-popover div lives inside it). */
function popoverElement(): Element | null {
  return document.querySelector('[data-o-overlay]');
}

function pressEscape(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

function submit(handle: TodoFormPopoverHandle): void {
  const form = handle.element?.querySelector('form') as HTMLFormElement & {
    requestSubmit(): void;
  };
  form.requestSubmit();
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  clearResourceCache();
  anchor = document.createElement('button');
  document.body.append(anchor);
});

afterEach(() => {
  for (const handle of openHandles.splice(0)) handle.close();
  anchor.remove();
  vi.unstubAllGlobals();
});

describe('openTodoFormPopover', () => {
  it('portals the form under the anchor and focuses the title input', async () => {
    const handle = open();

    expect(handle.open).toBe(true);
    expect(popoverElement()).toBeTruthy();
    expect(handle.element).toBe(popoverElement());
    // The width class the stylesheet keys the compact 320px popover on.
    expect(handle.element?.querySelector('.oc-popover.oc-todo-popover')).toBeTruthy();
    // field()'s ref focuses the control on a microtask after render.
    await settle();
    expect(document.activeElement).toBe(handle.element?.querySelector('.oc-field__input'));
  });

  it('closes on outside mousedown and reports it once', () => {
    const onClose = vi.fn();
    const handle = open({ onClose });

    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));

    expect(handle.open).toBe(false);
    expect(handle.element).toBeNull();
    expect(popoverElement()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stays open on mousedown inside the popover', () => {
    const onClose = vi.fn();
    const handle = open({ onClose });

    (handle.element?.querySelector('form') as Element).dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
    );

    expect(handle.open).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    const handle = open({ onClose });

    pressEscape();

    expect(handle.open).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('close() and Cancel both dismiss, and close() is idempotent', async () => {
    const onClose = vi.fn();
    const handle = open({ onClose });

    handle.close();
    handle.close();
    expect(onClose).toHaveBeenCalledTimes(1);

    const reopened = open({ onClose });
    const cancel = Array.from(reopened.element?.querySelectorAll('button') ?? []).find((btn) =>
      btn.textContent?.includes('Cancel'),
    ) as HTMLButtonElement;
    userEvent.click(cancel);
    await settle();
    expect(reopened.open).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('closes after a successful submit and reports todo + close', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(createdTodo, 201)),
    );
    const onSuccess = vi.fn();
    const onClose = vi.fn();
    const handle = open({ onClose, onSuccess });

    const title = handle.element?.querySelector('.oc-field__input') as HTMLInputElement;
    userEvent.type(title, 'Buy milk');
    submit(handle);
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(createdTodo));

    expect(handle.open).toBe(false);
    expect(popoverElement()).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the popover open when the server rejects the body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          {
            error: 'Invalid request body',
            details: [{ code: 'x', path: ['title'], message: 'Bad.' }],
          },
          400,
        ),
      ),
    );
    const handle = open();

    const title = handle.element?.querySelector('.oc-field__input') as HTMLInputElement;
    userEvent.type(title, 'Buy milk');
    submit(handle);
    await settle();

    expect(handle.open).toBe(true);
  });
});
