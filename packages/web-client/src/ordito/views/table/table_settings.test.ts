/**
 * Tests for the column settings popover.
 */
import { html } from '@orditojs/core';
import { render, settle, userEvent, type RenderResult } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TodoTableController } from './table_grid';

import { createTodoGrid } from './table_grid';
import { columnSettingsButton, columnSettingsContent } from './table_settings';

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

function fakeController(): {
  controller: TodoTableController;
  grid: ReturnType<typeof createTodoGrid>;
} {
  const grid = createTodoGrid([]);
  const controller = {
    grid: () => grid,
    setColumnVisible: (columnId: string, visible: boolean) =>
      grid.columnVisibility[columnId]?.set(visible),
  } as unknown as TodoTableController;
  return { controller, grid };
}

describe('columnSettingsContent', () => {
  it('toggles a column through setColumnVisible', async () => {
    const { controller, grid } = fakeController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    );
    result = render(() => html`${columnSettingsContent(controller)}`);

    const tagsToggle = [...result.container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Tags'),
    );
    expect(tagsToggle?.getAttribute('aria-checked')).toBe('true');

    await userEvent.click(tagsToggle!);
    await settle();

    expect(grid.columnVisibility['tags']?.peek()).toBe(false);
  });

  it('renders checkbox glyphs instead of raw booleans', async () => {
    const { controller } = fakeController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    );
    result = render(() => html`${columnSettingsContent(controller)}`);

    const tagsToggle = [...result.container.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Tags'),
    );
    await userEvent.click(tagsToggle!);
    await settle();

    const texts = [...result.container.querySelectorAll('button')].map(
      (button) => button.textContent ?? '',
    );
    expect(texts.some((text) => text.includes('\u2611'))).toBe(true);
    expect(texts.some((text) => text.includes('\u2610'))).toBe(true);
    expect(texts.some((text) => /\b(true|false)\b/.test(text))).toBe(false);
  });
});

describe('columnSettingsButton', () => {
  it('opens the settings popover from the gear', async () => {
    const { controller } = fakeController();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    );
    result = render(() => html`${columnSettingsButton(controller)}`);

    await userEvent.click(result.container.querySelector<HTMLElement>('.table-settings-button')!);
    await settle();

    const overlay = document.querySelector('[data-o-overlay]');
    expect(overlay?.querySelectorAll('.table-settings-item').length).toBeGreaterThan(0);
  });
});
