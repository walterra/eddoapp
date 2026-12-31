/**
 * Tests for the view-settings control: the view-mode switch drives the
 * state signal, and the column picker toggles visibility and persists
 * through the table preferences endpoint.
 */
import { effectScope, html, mount } from '@orditojs/core';
import { settle, userEvent } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFilterBarState, resetFilterBarState } from './filter_bar_state';
import { tableColumnsControl, viewModeSwitch } from './view_settings';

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

let container: HTMLElement;
let state: ReturnType<typeof createFilterBarState>;
let dispose: (() => void) | undefined;

function mountControl(): void {
  const scope = effectScope();
  scope.run(() => {
    dispose = mount(
      html`<div>${viewModeSwitch(state)} ${tableColumnsControl(state)}</div>`,
      container,
    );
  });
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  resetFilterBarState();
  state = createFilterBarState();
  container = document.createElement('div');
  document.body.append(container);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 204 })),
  );
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  vi.unstubAllGlobals();
  container.remove();
});

describe('viewModeSwitch', () => {
  it('renders three modes with the current one pressed', async () => {
    mountControl();
    await settle();
    const kanban = container.querySelector<HTMLButtonElement>(
      '.ob-view-mode__option[data-mode="kanban"]',
    )!;
    const table = container.querySelector<HTMLButtonElement>(
      '.ob-view-mode__option[data-mode="table"]',
    )!;
    expect(kanban.getAttribute('aria-pressed')).toBe('false');
    expect(table.getAttribute('aria-pressed')).toBe('true');
  });

  it('clicking a mode updates the viewMode signal', async () => {
    mountControl();
    await settle();
    userEvent.click(
      container.querySelector<HTMLButtonElement>('.ob-view-mode__option[data-mode="graph"]')!,
    );
    await settle();
    expect(state.viewMode()).toBe('graph');
    expect(
      container
        .querySelector<HTMLButtonElement>('.ob-view-mode__option[data-mode="graph"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true');
  });
});

describe('tableColumnsControl', () => {
  it('unchecking a column hides it and persists the selection', async () => {
    mountControl();
    await settle();
    const trigger = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.ob-filter__trigger'),
    ).find((entry) => entry.textContent?.includes('Columns'))!;
    userEvent.click(trigger);
    await settle();
    const checkbox = container.querySelector<HTMLInputElement>(
      '.ob-columns__checkbox[data-column="description"]',
    )!;
    expect(checkbox.checked).toBe(true);
    userEvent.click(checkbox);
    await settle();
    expect(state.tableColumns()).not.toContain('description');
    const put = vi.mocked(fetch).mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(String(put?.[0])).toBe('/api/users/preferences');
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ tableColumns: state.tableColumns() });
  });
});
