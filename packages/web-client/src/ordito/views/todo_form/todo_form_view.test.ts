/**
 * Tests for the ordito add-todo form view: typing drives the form state,
 * submit posts the expected alpha4 body, server field errors render per
 * field, and the tags field filters suggestions from the tags resource.
 */
import { clearResourceCache } from '@orditojs/core';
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

/** Submits via requestSubmit: jsdom does not produce the implicit-submission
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

function pressKey(input: HTMLInputElement, key: string): void {
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** Expands the "More options" section so advanced fields render. */
async function expandAdvanced(container: Element): Promise<void> {
  const toggle = container.querySelector('.oc-todo-form__toggle') as HTMLButtonElement;
  expect(toggle).toBeTruthy();
  userEvent.click(toggle);
  await settle();
}

function addTag(container: Element, tag: string): void {
  const input = container.querySelector('input[aria-label="Add tag"]') as HTMLInputElement;
  userEvent.type(input, tag);
  pressKey(input, 'Enter');
}

/** The create POST call among all fetch calls (tags GETs come along too). */
function postCall(fetchMock: ReturnType<typeof vi.fn>): [string, RequestInit] {
  const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
  const post = calls.find(([, init]) => init.method === 'POST');
  expect(post).toBeDefined();
  return post!;
}

/** Count of create POST calls (tags-resource GETs mount automatically). */
function postCallCount(fetchMock: ReturnType<typeof vi.fn>): number {
  return (fetchMock.mock.calls as unknown as Array<[string, RequestInit]>).filter(
    ([, init]) => init.method === 'POST',
  ).length;
}

function postedBody(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  return JSON.parse(String(postCall(fetchMock)[1].body)) as Record<string, unknown>;
}

/** Fetch stub: tags GET serves `tags`, everything else the created todo. */
function stubApi(tags: string[], created = makeCreatedTodo()): ReturnType<typeof vi.fn> {
  return vi.fn(async (url: string) => {
    if (url.includes('/api/todos/tags')) {
      return jsonResponse({ tags });
    }
    return jsonResponse(created, 201);
  });
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  clearResourceCache();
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
    const context = inputIn(view.container, 'Context');
    const due = inputIn(view.container, 'Due date');
    userEvent.clear(context);
    userEvent.type(context, 'work');
    userEvent.clear(due);
    userEvent.type(due, '2026-12-28');
    await expandAdvanced(view.container);
    userEvent.type(inputIn(view.container, 'Repeat every (days)'), '7');
    addTag(view.container, 'urgent');
    userEvent.type(
      fieldWrapper(view.container, 'Description').querySelector('textarea') as HTMLTextAreaElement,
      'two liters',
    );

    submitForm(view.container);
    await waitFor(() => expect(postCall(fetchMock)).toBeDefined());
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
    await waitFor(() => expect(postCall(fetchMock)).toBeDefined());

    const body = postedBody(fetchMock);
    expect(body.context).toBe('private');
    expect(body.due).toBe(formatDateInTimeZone(new Date(), getSystemTimeZone()));
  });

  it('uses the provided timezone for the due default', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm({ timeZone: 'Europe/Berlin' });
    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    submitForm(view.container);
    await waitFor(() => expect(postCall(fetchMock)).toBeDefined());

    expect(postedBody(fetchMock).due).toBe(formatDateInTimeZone(new Date(), 'Europe/Berlin'));
  });

  it('extracts a scheduled time from an HH:mm title prefix', async () => {
    const timeZone = getSystemTimeZone();
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm();
    userEvent.type(inputIn(view.container, 'Title'), '9:30 Standup');
    submitForm(view.container);
    await waitFor(() => expect(postCall(fetchMock)).toBeDefined());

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

    expect(postCallCount(fetchMock)).toBe(0);
    expect(errorIn(view.container, 'Title')).not.toBe('');
  });

  it('surfaces a malformed due date per field without posting', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm();
    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    const due = inputIn(view.container, 'Due date');
    userEvent.clear(due);
    userEvent.type(due, '28-12-2026');
    submitForm(view.container);
    await settle();

    expect(postCallCount(fetchMock)).toBe(0);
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
    await waitFor(() => expect(postCall(fetchMock)).toBeDefined());
    await waitFor(() => expect(errorIn(view.container, 'Title')).toBe('Title is required.'));
  });
});

describe('todoFormView link and parent fields', () => {
  it('posts a filled link and parentId', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm();
    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    await expandAdvanced(view.container);
    userEvent.type(inputIn(view.container, 'Link'), 'https://example.dev/todo');
    userEvent.type(inputIn(view.container, 'Parent ID'), 'p1');
    submitForm(view.container);
    await waitFor(() => expect(postCall(fetchMock)).toBeDefined());

    const body = postedBody(fetchMock);
    expect(body.link).toBe('https://example.dev/todo');
    expect(body.parentId).toBe('p1');
  });

  it('nulls empty link and parentId', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm();
    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    submitForm(view.container);
    await waitFor(() => expect(postCall(fetchMock)).toBeDefined());

    const body = postedBody(fetchMock);
    expect(body.link).toBeNull();
    expect(body.parentId).toBeNull();
  });

  it('hides the parent field and posts the fixed parent for subtasks', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(makeCreatedTodo(), 201));
    vi.stubGlobal('fetch', fetchMock);

    const view = mountForm({ parentTodo: { _id: 'p1', context: 'work' } });
    await expandAdvanced(view.container);
    expect(() => inputIn(view.container, 'Parent ID')).toThrowError();
    expect(inputIn(view.container, 'Context').value).toBe('work');
    userEvent.type(inputIn(view.container, 'Title'), 'Subtask');
    submitForm(view.container);
    await waitFor(() => expect(postCall(fetchMock)).toBeDefined());

    const body = postedBody(fetchMock);
    expect(body.context).toBe('work');
    expect(body.parentId).toBe('p1');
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

describe('todoFormView tag suggestions', () => {
  function tagInput(view: { container: Element }): HTMLInputElement {
    return view.container.querySelector('input[aria-label="Add tag"]') as HTMLInputElement;
  }

  function suggestionRows(view: { container: Element }): HTMLButtonElement[] {
    return Array.from(view.container.querySelectorAll('.oc-tag-suggestion'));
  }

  it('filters suggestions from the tags resource and adds one on click', async () => {
    vi.stubGlobal('fetch', stubApi(['urgent', 'urgent-care', 'home']));
    const view = mountForm();

    userEvent.type(tagInput(view), 'urgent');
    await waitFor(() => expect(suggestionRows(view)).toHaveLength(2));

    suggestionRows(view)[0].click();
    await settle();

    const chips = view.container.querySelectorAll('.oc-tag');
    expect(chips).toHaveLength(1);
    expect(chips[0].textContent).toContain('urgent');
    expect(tagInput(view).value).toBe('');
    // Empty entry matches every remaining tag: 'urgent' was added, so
    // 'urgent-care' and 'home' stay as suggestions, in source order.
    expect(suggestionRows(view).map((row) => row.textContent?.trim())).toEqual([
      'urgent-care',
      'home',
    ]);
  });

  it('selects a suggestion with ArrowDown and adds it with Enter', async () => {
    vi.stubGlobal('fetch', stubApi(['urgent', 'urgent-care']));
    const view = mountForm();
    const input = tagInput(view);

    userEvent.type(input, 'urgent');
    await waitFor(() => expect(suggestionRows(view)).toHaveLength(2));

    pressKey(input, 'ArrowDown');
    await settle();
    expect(suggestionRows(view)[0].getAttribute('aria-selected')).toBe('true');

    pressKey(input, 'Enter');
    await settle();
    expect(view.container.querySelectorAll('.oc-tag')).toHaveLength(1);
    expect(input.value).toBe('');
  });

  it('hides the suggestion list on Escape', async () => {
    vi.stubGlobal('fetch', stubApi(['urgent']));
    const view = mountForm();
    const input = tagInput(view);

    userEvent.type(input, 'urgent');
    await waitFor(() => expect(suggestionRows(view)).toHaveLength(1));

    pressKey(input, 'Escape');
    await settle();
    const list = view.container.querySelector('.oc-tag-suggestions') as HTMLElement;
    expect(list.hidden).toBe(true);
  });

  it('removes the last chip on Backspace with an empty entry', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const view = mountForm();
    addTag(view.container, 'urgent');
    await settle();

    pressKey(tagInput(view), 'Backspace');
    await settle();
    expect(view.container.querySelectorAll('.oc-tag')).toHaveLength(0);
  });
});

describe('todoFormView advanced expander', () => {
  it('keeps advanced fields hidden until More options expands them', async () => {
    const view = mountForm();
    const toggle = view.container.querySelector('.oc-todo-form__toggle') as HTMLButtonElement;
    expect(toggle.textContent?.trim()).toBe('More options');
    expect(() => inputIn(view.container, 'Description')).toThrowError();
    expect(() => inputIn(view.container, 'Repeat every (days)')).toThrowError();

    await expandAdvanced(view.container);
    expect(toggle.textContent?.trim()).toBe('Hide options');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const description = view.container.querySelector('.oc-todo-form__advanced textarea');
    expect(description).toBeTruthy();
    expect(inputIn(view.container, 'Repeat every (days)')).toBeTruthy();

    userEvent.click(toggle);
    await settle();
    expect(view.container.querySelector('.oc-todo-form__advanced textarea')).toBeNull();
  });

  it('collapses again after a successful expand', async () => {
    const view = mountForm();
    await expandAdvanced(view.container);
    const toggle = view.container.querySelector('.oc-todo-form__toggle') as HTMLButtonElement;
    userEvent.click(toggle);
    await settle();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(() => inputIn(view.container, 'Link')).toThrowError();
  });
});

describe('todoFormView pre-filled defaults', () => {
  it('pre-fills context and today, like the React initial state', () => {
    const view = mountForm();
    expect(inputIn(view.container, 'Context').value).toBe('private');
    expect(inputIn(view.container, 'Due date').value).toBe(
      formatDateInTimeZone(new Date(), getSystemTimeZone()),
    );
  });

  it('pre-fills the parent context for subtasks', () => {
    const view = mountForm({ parentTodo: { _id: 'p1', context: 'work' } });
    expect(inputIn(view.container, 'Context').value).toBe('work');
  });
});

describe('todoFormView dirty tracking', () => {
  it('starts dirty from the pre-filled defaults and turns per-field dirty on typing', async () => {
    const view = mountForm();
    expect(view.form.fields.title!.dirty.peek()).toBe(false);

    userEvent.type(inputIn(view.container, 'Title'), 'Buy milk');
    await settle();

    expect(view.form.dirty.peek()).toBe(true);
    expect(view.form.fields.title!.dirty.peek()).toBe(true);
    expect(view.form.values.peek().title).toBe('Buy milk');
  });
});
