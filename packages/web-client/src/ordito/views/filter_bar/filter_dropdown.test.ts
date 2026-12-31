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

  it('adds the click-away backdrop only while open and removes it on close', async () => {
    result = mountDropdown();
    expect(document.querySelectorAll('.ob-filter__backdrop')).toHaveLength(0);

    const trigger = result.container.querySelector<HTMLElement>('.ob-filter__trigger')!;
    await userEvent.click(trigger);
    await settle();
    expect(document.querySelectorAll('.ob-filter__backdrop')).toHaveLength(1);

    await userEvent.click(trigger);
    await settle();
    expect(document.querySelectorAll('.ob-filter__backdrop')).toHaveLength(0);
  });

  it('closes the panel from a backdrop click', async () => {
    result = mountDropdown();
    const trigger = result.container.querySelector<HTMLElement>('.ob-filter__trigger')!;
    await userEvent.click(trigger);
    await settle();

    const backdrop = document.querySelector<HTMLElement>('.ob-filter__backdrop')!;
    backdrop.click();
    await settle();

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelectorAll('.ob-filter__backdrop')).toHaveLength(0);
  });

  it('removes a lingering backdrop on dispose', async () => {
    result = mountDropdown();
    const trigger = result.container.querySelector<HTMLElement>('.ob-filter__trigger')!;
    await userEvent.click(trigger);
    await settle();
    expect(document.querySelectorAll('.ob-filter__backdrop')).toHaveLength(1);

    result.dispose();
    expect(document.querySelectorAll('.ob-filter__backdrop')).toHaveLength(0);
  });

  it('closes on a click matching autoCloseSelector', async () => {
    result = render(
      () =>
        html`${filterDropdown({
          label: 'Status',
          panel: html`<button type="button" class="ob-filter__option" data-value="all">
            All
          </button>`,
          autoCloseSelector: '.ob-filter__option',
        })}`,
    );
    const trigger = result.container.querySelector<HTMLElement>('.ob-filter__trigger')!;
    await userEvent.click(trigger);
    await settle();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const option = result.container.querySelector<HTMLElement>('.ob-filter__option')!;
    await userEvent.click(option);
    await settle();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the panel open on non-matching panel clicks', async () => {
    result = render(
      () =>
        html`${filterDropdown({
          label: 'Status',
          panel: html`<label class="ob-columns__row">
            <input type="checkbox" data-column="title" /> Title
          </label>`,
          autoCloseSelector: '.ob-filter__option',
        })}`,
    );
    const trigger = result.container.querySelector<HTMLElement>('.ob-filter__trigger')!;
    await userEvent.click(trigger);
    await settle();

    const label = result.container.querySelector<HTMLElement>('.ob-columns__row')!;
    await userEvent.click(label);
    await settle();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });
});
