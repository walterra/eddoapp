/**
 * Tests for the ordito add-todo form view: typing drives the form state,
 * submit posts the expected alpha4 body, and server field errors render
 * per field.
 */
import { render, settle, userEvent, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatDateInTimeZone, getSystemTimeZone, type Todo } from '@eddo/core-shared';

import { todoFormView, type TodoFormHandles } from './todo_form_view';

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

function makeCreatedTodo(overrides: Partial<Todo> = {}): Todo {
  return {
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
    ...overrides,
  };
}

const mounted: Array<{ dispose(): void }> = [];

function mountForm(
  options: Parameters<typeof todoFormView>[0] = {},
): ReturnType<typeof render<TodoFormHandles>> {
  const view = render<TodoFormHandles>((handles) => todoFormView(options)(handles));
  mounted.push(view.form);
  return view;
}

function fieldWrapper(container: Element, label: string): HTMLElement {
  for (const wrapper of container.querySelectorAll('.oc-field')) {
    if (wrapper.querySelector('.oc-field__label')?.textContent === label) {
      return wrapper as HTMLElement;
    }
  }
  throw new Error(`no field labeled "${label}"`);
}

function inputIn(container: Element, label: string): HTMLInputElement {
  return fieldWrapper(container, label).querySelector('input') as HTMLInputElement;
}

function errorIn(container: Element, label: string): string {
  return fieldWrapper(container, label).querySelector('.oc-field__error')?.textContent ?? '';
}

/**
 * Submits via requestSubmit: jsdom does not produce the implicit-submission
 * submit event from a plain button click, but requestSubmit fires the same
 * cancelable submit event a real submit produces.
 */
function submitForm(container: Element): void {
  const form = container.querySelector('form') as HTMLFormElement & {
    requestSubmit(): void;
  };
  expect(form).toBeTruthy();
  form.requestSubmit();
}

function addTag(container: Element, tag: string): void {
  const input = container.querySelector('input[aria-label="Add tag"]') as HTMLInputElement;
  userEvent.type(input, tag);
  input.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
  );
}

function postedBody(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
  return JSON.parse(String(calls[0][1].body)) as Record<string, unknown>;
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  for (const form of mounted.splice(0)) form.dispose();
  vi.unstubAllGlobals();
});

describe('todoFormView submit flow', () => {
  it('posts the expected alpha4 body and resets on success', async () => {
    const created = makeCreatedTodo();
    const fetchMock = vi.fn(async () => jsonResponse(created, 201));
    vi.stubGlobal('fetch', fetchMock);
    const onSuccess = vi.fn();

    const view = mountForm({ onSuccess });
    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    userEvent.type(inputIn(view.container, 'Context'), 'work');
    userEvent.type(inputIn(view.container, 'Due date'), '2026-12-28');
    userEvent.type(inputIn(view.container, 'Repeat every (days)'), '7');
    addTag(view.container, 'urgent');
    userEvent.type(
      fieldWrapper(view.container, 'Description').querySelector('textarea') as HTMLTextAreaElement,
      'two liters',
    );

    submitForm(view.container);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0][0]).toBe('/api/todos');
    expect(postedBody(fetchMock)).toEqual({
      active: {},
      completed: null,
      context: 'work',
      description: 'two liters',
      due: '2026-12-28',
      link: null,
      parentId: null,
      repeat: 7,
      scheduledTime: null,
      scheduledTimeZone: null,
      tags: ['urgent'],
      title: 'Buy milk',
      version: 'alpha4',
    });
    await settle();
    expect(onSuccess).toHaveBeenCalledWith(created);
    expect((inputIn(view.container, 'Title') as HTMLInputElement).value).toBe('');
  });

  it('defaults context and due when untouched', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm();
    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    submitForm(view.container);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const body = postedBody(fetchMock);
    expect(body.context).toBe('private');
    expect(body.due).toBe(formatDateInTimeZone(new Date(), getSystemTimeZone()));
  });

  it('extracts a scheduled time from an HH:mm title prefix', async () => {
    const timeZone = getSystemTimeZone();
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm();
    userEvent.type(inputIn(view.container, 'Title'), '9:30 Standup');
    submitForm(view.container);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const body = postedBody(fetchMock);
    expect(body.title).toBe('Standup');
    expect(body.scheduledTime).toBe('09:30');
    expect(body.scheduledTimeZone).toBe(timeZone);
  });

  it('blocks submit and flags the empty title per field', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm();
    submitForm(view.container);
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(errorIn(view.container, 'Title')).not.toBe('');
  });

  it('surfaces a malformed due date per field without posting', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm();
    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    userEvent.type(inputIn(view.container, 'Due date'), '28-12-2026');
    submitForm(view.container);
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(errorIn(view.container, 'Due date')).toBe('Use YYYY-MM-DD format.');
  });

  it('renders server field errors per field', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          error: 'Invalid request body',
          details: [{ code: 'minLength', path: ['title'], message: 'Title is required.' }],
        },
        400,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm();
    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    submitForm(view.container);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(errorIn(view.container, 'Title')).toBe('Title is required.'));
  });
});

describe('todoFormView tags field', () => {
  it('adds a tag chip on Enter and removes it again', async () => {
    const view = mountForm();
    addTag(view.container, 'urgent');
    await settle();

    const chips = () => view.container.querySelectorAll('.oc-tag');
    expect(chips()).toHaveLength(1);
    expect(chips()[0].textContent).toContain('urgent');

    (chips()[0].querySelector('button') as HTMLButtonElement).click();
    await settle();
    expect(chips()).toHaveLength(0);
  });

  it('clears the entry input after adding', async () => {
    const view = mountForm();
    const input = view.container.querySelector('input[aria-label="Add tag"]') as HTMLInputElement;
    addTag(view.container, 'urgent');
    await settle();

    expect(input.value).toBe('');
  });
});

describe('todoFormView dirty tracking', () => {
  it('starts clean and turns dirty on typing', async () => {
    const view = mountForm();
    expect(view.form.dirty.peek()).toBe(false);

    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    await settle();

    expect(view.form.dirty.peek()).toBe(true);
    expect(view.form.fields.title!.dirty.peek()).toBe(true);
    expect(view.form.values.peek().title).toBe('Buy milk');
  });
});
