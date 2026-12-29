/**
 * Dropdown filter control for the ordito filter bar.
 *
 * A trigger button (label + optional reactive count badge) with an
 * absolutely positioned panel toggled by a local open signal — the ordito
 * counterpart of the React filters' "button + fixed-inset click catcher +
 * dropdown panel" pattern (src/components/status_filter.tsx and friends).
 * The panel is a caller-supplied template.
 *
 * Escape closes an open dropdown and returns focus to its trigger; the
 * keydown listener lives on the document while mounted so Escape works
 * from anywhere inside (or outside) the panel.
 */

import { computed, html, signal, type Computed, type TemplateResult } from '@orditojs/core';

/** Options for {@link filterDropdown}. */
export interface FilterDropdownOptions {
  /** Visible trigger label; a computed keeps it reactive. */
  readonly label: string | Computed<string>;
  /** Reactive selected-count badge; omit for no badge. */
  readonly count?: Computed<number>;
  /** Panel content rendered inside the dropdown. */
  readonly panel: TemplateResult;
  /** Reactive "filter is active" styling flag. */
  readonly active?: Computed<boolean>;
}

/**
 * Builds a dropdown filter control.
 *
 * @param options trigger label, optional count badge, panel, active flag
 * @return the dropdown template (call inside an effect scope for reactivity)
 */
export function filterDropdown(options: FilterDropdownOptions): TemplateResult {
  const open = signal(false);
  const panelHidden = computed(() => !open());
  const close = (): void => open.set(false);
  const rootClass = computed(() =>
    options.active?.() ? 'ob-filter ob-filter--active' : 'ob-filter',
  );
  let trigger: HTMLButtonElement | null = null;
  /** Escape closes the open dropdown and refocuses the trigger button. */
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || !open()) return;
    close();
    trigger?.focus();
  };
  document.addEventListener('keydown', onKeyDown);
  const badge = options.count
    ? html`<span class="ob-filter__count" hidden=${computed(() => options.count!() === 0)}
        >${options.count}</span
      >`
    : html``;
  const template = html`<div class=${rootClass}>
    <button
      type="button"
      class="ob-filter__trigger"
      aria-haspopup="true"
      aria-expanded=${computed(() => String(open()))}
      onclick=${() => open.update((value) => !value)}
      ref=${(element: Element | null): void => {
        trigger = element as HTMLButtonElement | null;
      }}
    >
      <span>${options.label}</span>${badge}
    </button>
    <div class="ob-filter__backdrop" hidden=${panelHidden} onclick=${close}></div>
    <div class="ob-filter__panel" hidden=${panelHidden}>${options.panel}</div>
  </div>`;
  return {
    fragment: template.fragment,
    dispose: (): void => {
      document.removeEventListener('keydown', onKeyDown);
      template.dispose();
    },
  };
}
