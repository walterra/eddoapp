/**
 * Tests for the ordito flyout edit form: validation blocks the save,
 * saving persists through the audited update mutation (PUT + audit POST)
 * and invokes onSaved, and the blocked-by editor feeds the save body.
 */
import { clearResourceCache } from '@orditojs/core';
import { render, settle, userEvent, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { authState } from '../auth/auth_state';
import { createFlyoutEditor } from './flyout_form';
import { FLYOUT_FORM_STYLE_ID } from './flyout_form_styles';

/** Builds a minimal todo fixture. */
function makeTodo(overrides: Partial<Todo> = {}): Todo {
  return {
    _id: 't1',
    _rev: '1-abc',
    active: {},
    blockedBy: [],
    completed: null,
    context: 'private',
    description: '',
    due: '2026-12-28',
    externalId: null,
    link: null,
    metadata: {},
    notes: [],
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

/** Stub fetch: todo GETs resolve the fixture, PUT saves, audit POST logs. */
function stubApi(saved: Todo): ReturnType<typeof vi.fn> {
  return vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/api/todos/tags')) {
      return new Response(JSON.stringify([]), {
        headers: { 'Content-Type': 'application/json' },
        status: 200,
      });
    }
    if (url.includes('/api/audit-log')) {
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' },
        status: 200,
      });
    }
    if (init?.method === 'PUT') {
      return new Response(JSON.stringify(saved), {
        headers: { 'Content-Type': 'application/json' },
        status: 200,
      });
    }
    return new Response(JSON.stringify(saved), {
      headers: { 'Content-Type': 'application/json' },
      status: 200,
    });
  });
}

/** The PUT call among all fetch calls. */
function putCall(fetchMock: ReturnType<typeof vi.fn>): RequestInit | undefined {
  return (fetchMock.mock.calls as unknown as Array<[string, RequestInit | undefined]>).find(
    ([, init]) => init?.method === 'PUT',
  )?.[1];
}

/** The audit POST call among all fetch calls. */
function auditCalls(fetchMock: ReturnType<typeof vi.fn>): RequestInit[] {
  return (fetchMock.mock.calls as unknown as Array<[string, RequestInit | undefined]>)
    .filter(([url, init]) => url.includes('/api/audit-log') && init?.method === 'POST')
    .map(([, init]) => init as RequestInit);
}

/** Finds the input of the labeled field. */
function inputFor(container: Element, label: string): HTMLInputElement {
  for (const wrapper of container.querySelectorAll('.oc-field')) {
    if (wrapper.querySelector('.oc-field__label')?.textContent === label) {
      return wrapper.querySelector('input') as HTMLInputElement;
    }
  }
  throw new Error(`no field labeled "${label}"`);
}

/** Replaces the input value and fires the input event. */
function setValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Submits via requestSubmit (jsdom has no implicit submission). */
function submit(container: Element): void {
  (container.querySelector('form') as HTMLFormElement & { requestSubmit(): void }).requestSubmit();
}

/** In-memory localStorage stub: Node 26's jsdom environment ships no
 * localStorage global, so tests stub one (the table tests' pattern). */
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
};

beforeEach(() => {
  clearResourceCache();
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  authState.logout();
  localStorageMock.clear();
  vi.unstubAllGlobals();
});

describe('flyout edit form', () => {
  it('saves edits through the audited update mutation', async () => {
    const saved = makeTodo({ title: 'Buy oat milk' });
    const fetchMock = stubApi(saved);
    vi.stubGlobal('fetch', fetchMock);
    const onSaved = vi.fn();
    // Seed a valid (unexpired) JWT so the audit-log write actually posts.
    const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }));
    localStorageMock.setItem(
      'authToken',
      JSON.stringify({ token: `header.${payload}.sig`, username: 'tester' }),
    );
    authState.hydrate();

    const view = render(
      () => createFlyoutEditor(makeTodo(), { onSaved, timeZone: 'UTC' }).template,
    );
    setValue(inputFor(view.container, 'Todo'), 'Buy oat milk');
    submit(view.container);
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));

    const put = putCall(fetchMock);
    expect(put).toBeDefined();
    const body = JSON.parse(String(put?.body)) as Record<string, unknown>;
    expect(body['title']).toBe('Buy oat milk');
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(auditCalls(fetchMock)).toHaveLength(1);
    view.dispose();
  });

  it('blocks the save when the title is empty and shows the error', async () => {
    const fetchMock = stubApi(makeTodo());
    vi.stubGlobal('fetch', fetchMock);

    const view = render(() => createFlyoutEditor(makeTodo(), { onSaved: vi.fn() }).template);
    setValue(inputFor(view.container, 'Todo'), '');
    submit(view.container);
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(putCall(fetchMock)).toBeUndefined();
    expect(view.container.querySelector('.oc-field__error')?.textContent).toMatch(/title/i);
    view.dispose();
  });

  it('feeds the blocked-by editor into the saved body', async () => {
    const fetchMock = stubApi(makeTodo());
    vi.stubGlobal('fetch', fetchMock);

    const view = render(() => createFlyoutEditor(makeTodo(), { onSaved: vi.fn() }).template);
    const blockedBy = view.container.querySelector('[data-testid="flyout-blocked-by"]');
    expect(blockedBy).toBeTruthy();
    const entry = blockedBy?.querySelector(
      'input[aria-label="Add blocker ID"]',
    ) as HTMLInputElement;
    userEvent.type(entry, 'b42');
    entry.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    submit(view.container);
    await waitFor(() => expect(putCall(fetchMock)).toBeDefined());

    const body = JSON.parse(String(putCall(fetchMock)?.body)) as Record<string, unknown>;
    expect(body['blockedBy']).toEqual(['b42']);
    view.dispose();
  });

  it('seeds every field from the loaded todo', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    );
    const view = render(
      () =>
        createFlyoutEditor(makeTodo({ context: 'work', due: '2027-03-03', repeat: 2 }), {
          onSaved: vi.fn(),
        }).template,
    );
    expect(inputFor(view.container, 'Todo').value).toBe('Buy milk');
    expect(inputFor(view.container, 'Context').value).toBe('work');
    expect(inputFor(view.container, 'Due date').value).toBe('2027-03-03');
    expect(inputFor(view.container, 'Repeat in X days').value).toBe('2');
    await waitFor(() => expect(view.container).toBeTruthy());
    view.dispose();
  });

  it('opens clean: seeded values are the baseline, not edits', () => {
    const editor = createFlyoutEditor(makeTodo(), { onSaved: vi.fn() });
    // The kit's version-stamped dirty marks seeded values dirty (no public
    // resnapshot); the editor's baseline predicate is the user-facing truth.
    expect(editor.form.dirty()).toBe(true);
    expect(editor.isDirty()).toBe(false);
  });

  it('reports dirty after a real edit and clean again when the value reverts', () => {
    const editor = createFlyoutEditor(makeTodo(), { onSaved: vi.fn() });
    const view = render(() => editor.template);
    const title = inputFor(view.container, 'Todo');
    setValue(title, 'Changed');
    expect(editor.isDirty()).toBe(true);
    setValue(title, 'Buy milk');
    expect(editor.isDirty()).toBe(false);
    view.dispose();
  });

  it('carries the scoped suppression class and injects its stylesheet once', () => {
    const editor = createFlyoutEditor(makeTodo(), { onSaved: vi.fn() });
    const form = editor.template.fragment.querySelector('form');
    expect(form?.classList.contains('oc-flyout-form')).toBe(true);
    createFlyoutEditor(makeTodo(), { onSaved: vi.fn() });
    const styles = document.querySelectorAll(`#${FLYOUT_FORM_STYLE_ID}`);
    expect(styles).toHaveLength(1);
    expect((styles[0] as HTMLStyleElement).textContent).toContain(
      '.oc-flyout-form .oc-field__dirty',
    );
  });
});
