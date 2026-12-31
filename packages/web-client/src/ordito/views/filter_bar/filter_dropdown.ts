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

import {
  computed,
  effect,
  effectScope,
  html,
  signal,
  type Computed,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';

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
  /**
   * CSS selector whose clicked descendants close the dropdown (React
   * parity: single-choice filters close on selection; multi-choice chip
   * and column panels stay open).
   */
  readonly autoCloseSelector?: string;
}

/** The click-away backdrop lifecycle bound to an open signal. */
interface BackdropController {
  /** Removes the backdrop immediately (dispose path). */
  hide(): void;
  /** Stops the effect scope driving the backdrop (dispose path). */
  dispose(): void;
}

/**
 * Adds the click-away backdrop only while `open` is true and removes it on
 * close, on {@link BackdropController.hide}, and on scope teardown: an
 * imperative lifecycle keeps a stray backdrop (which would block clicks with
 * its fixed full-viewport layer) from lingering in the DOM.
 *
 * @param open reactive open flag of the owning dropdown
 * @param close callback fired on a backdrop click
 * @return the backdrop controller
 */
function createBackdropController(open: Signal<boolean>, close: () => void): BackdropController {
  let backdrop: HTMLDivElement | undefined;
  const scope = effectScope();
  scope.run(() => {
    effect(() => {
      if (!open()) {
        backdrop?.remove();
        backdrop = undefined;
        return;
      }
      if (backdrop !== undefined) return;
      backdrop = document.createElement('div');
      backdrop.className = 'ob-filter__backdrop';
      backdrop.addEventListener('click', close);
      document.body.append(backdrop);
    });
  });
  return {
    hide: (): void => {
      backdrop?.remove();
      backdrop = undefined;
    },
    dispose: (): void => scope.dispose(),
  };
}

/**
 * Builds the auto-close panel click handler for single-choice dropdowns.
 *
 * @param selector CSS selector whose clicked descendants close the dropdown
 * @param close callback closing the dropdown
 * @return the panel click handler (undefined without a selector)
 */
function createPanelClickHandler(
  selector: string | undefined,
  close: () => void,
): ((event: Event) => void) | undefined {
  if (selector === undefined) return undefined;
  return (event: Event): void => {
    const target = event.target as Element | null;
    if (target !== null && target.closest(selector) !== null) close();
  };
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
  const close = (): void => {
    open.set(false);
  };
  const backdrop = createBackdropController(open, close);
  const onPanelClick = createPanelClickHandler(options.autoCloseSelector, close);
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
    <div class="ob-filter__panel" hidden=${panelHidden} onclick=${onPanelClick}>
      ${options.panel}
    </div>
  </div>`;
  return {
    fragment: template.fragment,
    dispose: (): void => {
      document.removeEventListener('keydown', onKeyDown);
      backdrop.hide();
      backdrop.dispose();
      template.dispose();
    },
  };
}
