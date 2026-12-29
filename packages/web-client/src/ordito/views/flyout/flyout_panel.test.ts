/**
 * Tests for the flyout mount wiring: the drawer portals into document.body,
 * opens on the flyout state, rebuilds its body on mode change, disposes the
 * previous editor scope, and tears down completely.
 */
import { clearResourceCache } from '@orditojs/core';
import { settle, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { mountTodoFlyout } from './flyout_panel';
import { flyout, resetFlyoutState } from './flyout_state';

vi.mock('../../../api/attachments_api', () => ({
  listAttachmentDocs: vi.fn(async () => []),
  uploadAttachment: vi.fn(async (): Promise<void> => undefined),
  deleteAttachment: vi.fn(async (): Promise<void> => undefined),
  fetchAttachmentFile: vi.fn(async (): Promise<Blob> => new Blob()),
}));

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

/** Stub fetch serving the fixture for todo GETs. */
function stubApi(todo: Todo): ReturnType<typeof vi.fn> {
  return vi.fn(async (url: string) => {
    if (url.includes('/api/todos')) {
      return new Response(JSON.stringify(todo), {
        headers: { 'Content-Type': 'application/json' },
        status: 200,
      });
    }
    return new Response('{}', { headers: { 'Content-Type': 'application/json' }, status: 200 });
  });
}

const mounted: Array<() => void> = [];

/** Mounts the flyout and registers the teardown. */
function mountFlyout(): void {
  mounted.push(mountTodoFlyout());
}

function drawer(): HTMLElement | null {
  return document.querySelector('[data-testid="todo-flyout"]');
}

beforeEach(() => {
  clearResourceCache();
  resetFlyoutState();
  vi.stubGlobal('fetch', stubApi(makeTodo()));
});

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.();
  resetFlyoutState();
  vi.unstubAllGlobals();
});

describe('flyout mount', () => {
  it('stays hidden while no todo is open', async () => {
    mountFlyout();
    await settle();
    expect(drawer()?.hasAttribute('hidden')).toBe(true);
  });

  it('opens with the view fields when a todo opens', async () => {
    mountFlyout();
    flyout.openTodo(makeTodo());
    await settle();

    await waitFor(() => expect(drawer()?.hasAttribute('hidden')).toBe(false));
    const body = document.querySelector('[data-testid="flyout-view"]');
    expect(body?.textContent).toContain('Buy milk');
  });

  it('rebuilds the body in edit mode on mode toggle', async () => {
    mountFlyout();
    flyout.openTodo(makeTodo());
    await settle();
    await waitFor(() => expect(drawer()?.hasAttribute('hidden')).toBe(false));

    const toggle = document.querySelector(
      '[data-testid="flyout-mode-toggle"]',
    ) as HTMLButtonElement;
    toggle.click();
    await settle();

    expect(document.querySelector('[data-testid="flyout-edit-form"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="flyout-view"]')).toBeNull();
  });

  it('closes on the close button and hides the drawer', async () => {
    mountFlyout();
    flyout.openTodo(makeTodo());
    await settle();
    await waitFor(() => expect(drawer()?.hasAttribute('hidden')).toBe(false));

    const close = document.querySelector('button[aria-label="Close"]') as HTMLButtonElement;
    close.click();
    await settle();

    expect(drawer()?.hasAttribute('hidden')).toBe(true);
    expect(document.querySelector('[data-testid="flyout-body"]')?.childElementCount).toBe(0);
  });

  it('teardown removes the portalled drawer', async () => {
    mountFlyout();
    flyout.openTodo(makeTodo());
    await settle();
    await waitFor(() => expect(drawer()).toBeTruthy());

    mounted.pop()?.();
    expect(drawer()).toBeNull();
  });

  it('renders the unsaved-changes dialog with its actions on every open', async () => {
    mountFlyout();

    const editDirtyAndClose = async (): Promise<void> => {
      (document.querySelector('[data-testid="flyout-mode-toggle"]') as HTMLButtonElement).click();
      await settle();
      const input = document.querySelector(
        '[data-testid="flyout-edit-form"] input',
      ) as HTMLInputElement;
      input.value = 'changed';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await settle();
      const close = document.querySelector(
        '[data-testid="todo-flyout"] header button[aria-label="Close"]',
      ) as HTMLButtonElement;
      close.click();
      await settle();
    };

    flyout.openTodo(makeTodo());
    await settle();
    await waitFor(() => expect(drawer()?.hasAttribute('hidden')).toBe(false));

    for (let round = 0; round < 2; round += 1) {
      await editDirtyAndClose();
      const dialog = document.querySelector('[role="dialog"]');
      expect(dialog).toBeTruthy();
      expect(dialog?.textContent).toContain('You have unsaved changes');
      const discard = [...(dialog?.querySelectorAll('button') ?? [])].find(
        (btn) => btn.textContent?.trim() === 'Discard',
      );
      expect(discard).toBeTruthy();
      (discard as HTMLButtonElement).click();
      await settle();
      expect(drawer()?.hasAttribute('hidden')).toBe(true);

      flyout.openTodo(makeTodo());
      await settle();
      await waitFor(() => expect(drawer()?.hasAttribute('hidden')).toBe(false));
    }
  });
});
