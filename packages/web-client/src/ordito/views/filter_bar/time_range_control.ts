/**
 * Time-range filter control: period options plus custom bounds.
 *
 * React parity: TimeRangeFilter (src/components/time_range_filter.tsx).
 * The custom section shows date inputs and an Apply button; applying
 * requires both bounds (React disables Apply until then).
 */

import { computed, html, signal, type Computed, type TemplateResult } from '@orditojs/core';

import type { TimeRange, TimeRangeType } from './filter_bar_types';
import { filterDropdown } from './filter_dropdown';

/** Period options (labels mirror time_range_filter.tsx). */
export const TIME_RANGE_OPTIONS: readonly { value: TimeRangeType; label: string }[] = [
  { value: 'current-day', label: 'Day' },
  { value: 'current-week', label: 'Week' },
  { value: 'current-month', label: 'Month' },
  { value: 'current-year', label: 'Year' },
  { value: 'all-time', label: 'All time' },
  { value: 'custom', label: 'Custom range' },
];

/** Resolves the trigger label for a selection. */
export function timeRangeLabel(timeRange: TimeRange): string {
  if (timeRange.type === 'custom' && timeRange.startDate && timeRange.endDate) {
    return `${timeRange.startDate} to ${timeRange.endDate}`;
  }
  return TIME_RANGE_OPTIONS.find((option) => option.value === timeRange.type)?.label ?? 'Week';
}

/** Builds the custom-bounds section: two date inputs and Apply. */
function customBoundsControls(
  selected: Computed<TimeRange>,
  onApply: (start: string, end: string) => void,
): TemplateResult {
  const startInput = signal('');
  const endInput = signal('');
  const showCustom = computed(() => selected().type === 'custom');
  const canApply = computed(() => startInput() !== '' && endInput() !== '');
  return html`<div class="ob-filter__custom" hidden=${computed(() => !showCustom())}>
    <label class="ob-filter__custom-label"
      >Start
      <input
        type="date"
        class="ob-filter__custom-start"
        oninput=${(event: Event) => startInput.set((event.target as HTMLInputElement).value)}
      />
    </label>
    <label class="ob-filter__custom-label"
      >End
      <input
        type="date"
        class="ob-filter__custom-end"
        oninput=${(event: Event) => endInput.set((event.target as HTMLInputElement).value)}
      />
    </label>
    <button
      type="button"
      class="ob-filter__custom-apply"
      disabled=${computed(() => !canApply())}
      onclick=${() => onApply(startInput(), endInput())}
    >
      Apply
    </button>
  </div>`;
}

/** Builds the time-range dropdown control. */
export function timeRangeFilter(
  selected: Computed<TimeRange>,
  onSelect: (range: TimeRange) => void,
  onApplyCustom: (start: string, end: string) => void,
): TemplateResult {
  const label = computed(() => timeRangeLabel(selected()));
  const options = html`<div class="ob-filter__options">
    ${TIME_RANGE_OPTIONS.map(
      (option) =>
        html`<button
          type="button"
          class="ob-filter__option"
          data-value=${option.value}
          aria-pressed=${computed(() => String(selected().type === option.value))}
          onclick=${() => onSelect({ type: option.value })}
        >
          ${option.label}
        </button>`,
    )}
  </div>`;
  // Single choices close the panel on selection (React parity); the "custom
  // range" option stays open so its date inputs are reachable, and applying
  // custom bounds closes it.
  return filterDropdown({
    label,
    panel: html`${options}
    ${customBoundsControls(selected, (start, end) => onApplyCustom(start, end))}`,
    active: computed(() => selected().type !== 'current-week'),
    autoCloseSelector: ".ob-filter__option:not([data-value='custom']), .ob-filter__custom-apply",
  });
}
