/**
 * Tests for the ordito filter-bar dropdown control: trigger toggling,
 * panel visibility and the Escape-to-close behavior.
 */
import { html } from '@orditojs/core';
import { render, settle, userEvent, type RenderResult } from '@orditojs/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { filterDropdown } from './filter_dropdown';

let result: RenderResult | undefined;

afterEach(() => {
  result?.dispose();
  result?.container.remove();
  result = undefined;
});

/** Dispatches a real bubbling Escape keydown on the document. */
function pressEscape(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

/** A panel template with a recognizable marker. */
function panel(): ReturnType<typeof html> {
  return html`<div data-testid="dropdown-panel">panel</div>`;
}

/** Renders one dropdown filter control. */
function mountDropdown(): RenderResult {
  return render(
    () =>
      html`${filterDropdown({
        label: 'Status',
        panel: panel(),
      })}`,
  );
}

describe('filterDropdown', () => {
  it('toggles the panel from the trigger', async () => {
    result = mountDropdown();
    const trigger = result.container.querySelector<HTMLElement>('.ob-filter__trigger')!;
    expect(result.container.querySelector('.ob-filter__panel')!.hasAttribute('hidden')).toBe(true);

    await userEvent.click(trigger);
    await settle();
    expect(result.container.querySelector('.ob-filter__panel')!.hasAttribute('hidden')).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    await userEvent.click(trigger);
    await settle();
    expect(result.container.querySelector('.ob-filter__panel')!.hasAttribute('hidden')).toBe(true);
  });

  it('closes on Escape while open', async () => {
    result = mountDropdown();
    const trigger = result.container.querySelector<HTMLElement>('.ob-filter__trigger')!;
    await userEvent.click(trigger);
    await settle();

    pressEscape();
    await settle();

    expect(result.container.querySelector('.ob-filter__panel')!.hasAttribute('hidden')).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('returns focus to the trigger on Escape', async () => {
    // Attach the container so jsdom treats focus() as real.
    result = render(
      () =>
        html`${filterDropdown({
          label: 'Status',
          panel: panel(),
        })}`,
      { container: document.body.appendChild(document.createElement('div')) },
    );
    const trigger = result.container.querySelector<HTMLElement>('.ob-filter__trigger')!;
    await userEvent.click(trigger);
    await settle();

    pressEscape();
    await settle();

    expect(document.activeElement).toBe(trigger);
  });

  it('ignores Escape while closed', async () => {
    result = mountDropdown();
    pressEscape();
    await settle();

    const trigger = result.container.querySelector<HTMLElement>('.ob-filter__trigger')!;
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).not.toBe(trigger);
  });
});
