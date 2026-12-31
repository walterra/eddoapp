/**
 * Filter controls for the ordito filter bar.
 *
 * React parity: StatusFilter, TimeTrackingFilter, TimeRangeFilter,
 * TagFilter and EddoContextFilter (src/components/*.tsx). The board's
 * button-group styling is reused for single-choice filters; the multi-
 * choice tag/context filters use the dropdown with chips + suggestions.
 */

import { computed, html, type Computed, type TemplateResult } from '@orditojs/core';

import type { CompletionStatus, TimeTrackingStatus } from './filter_bar_types';
import { filterDropdown } from './filter_dropdown';

/** Single-choice options of a filter dropdown. */
interface Option {
  readonly value: string;
  readonly label: string;
}

/** Status dropdown options (labels mirror status_filter.tsx). */
export const STATUS_OPTIONS: readonly Option[] = [
  { value: 'all', label: 'All' },
  { value: 'incomplete', label: 'Incomplete' },
  { value: 'completed', label: 'Completed' },
];

/** Time-tracking options (labels mirror time_tracking_filter.tsx). */
export const TRACKING_OPTIONS: readonly Option[] = [
  { value: 'all', label: 'Tracking: all' },
  { value: 'tracking', label: 'Tracking: active' },
  { value: 'not-tracking', label: 'Tracking: inactive' },
];

/** Builds one option button row for a single-choice filter. */
function optionRow(
  options: readonly Option[],
  selected: Computed<string>,
  onSelect: (value: string) => void,
): TemplateResult {
  return html`<div class="ob-filter__options">
    ${options.map(
      (option) =>
        html`<button
          type="button"
          class="ob-filter__option"
          data-value=${option.value}
          aria-pressed=${computed(() => String(selected() === option.value))}
          onclick=${() => onSelect(option.value)}
        >
          ${option.label}
        </button>`,
    )}
  </div>`;
}

/** Builds the completion-status dropdown. */
export function statusFilter(
  selected: Computed<CompletionStatus>,
  onSelect: (status: CompletionStatus) => void,
): TemplateResult {
  const label = computed(() => {
    const option = STATUS_OPTIONS.find((entry) => entry.value === selected());
    return option?.label ?? 'All';
  });
  return filterDropdown({
    label,
    panel: optionRow(STATUS_OPTIONS, selected, (value) => onSelect(value as CompletionStatus)),
    active: computed(() => selected() !== 'all'),
    autoCloseSelector: '.ob-filter__option',
  });
}

/** Builds the time-tracking dropdown. */
export function timeTrackingFilter(
  selected: Computed<TimeTrackingStatus>,
  onSelect: (status: TimeTrackingStatus) => void,
): TemplateResult {
  const label = computed(
    () => TRACKING_OPTIONS.find((entry) => entry.value === selected())?.label ?? 'Tracking: all',
  );
  return filterDropdown({
    label,
    panel: optionRow(TRACKING_OPTIONS, selected, (value) => onSelect(value as TimeTrackingStatus)),
    active: computed(() => selected() !== 'all'),
    autoCloseSelector: '.ob-filter__option',
  });
}
