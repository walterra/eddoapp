/**
 * Board header for the ordito board view.
 *
 * Range navigation with period-aware prev/next, the time-range period picker
 * (day/week/month/year/all-time/custom with explicit bounds), completion
 * status buttons, context chips, and tag chips — mirroring the React board's
 * header controls driven by currentDate/selectedTimeRange props.
 */

import { type Computed, computed, html, keyed, signal, type TemplateResult } from '@orditojs/core';
import { button } from '@orditojs/ui-components';

import { type CompletionStatus } from './board_columns';
import { type TimeRangePeriod } from './time_range';

/** Period picker options in display order. */
export const PERIOD_OPTIONS: ReadonlyArray<{ value: TimeRangePeriod; label: string }> = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
  { value: 'all-time', label: 'All time' },
  { value: 'custom', label: 'Custom range' },
];

/** Reactive header state and callbacks the template binds against. */
export interface BoardHeaderDeps {
  /** Human-readable label of the current range/selection. */
  readonly rangeLabel: Computed<string>;
  /** Whether prev/next navigation applies to the current period. */
  readonly canShift: Computed<boolean>;
  /** Shifts the range by period units (negative moves backwards). */
  readonly onShift: (steps: number) => void;
  /** Re-anchors the view on today. */
  readonly onToday: () => void;
  /** Selected time-range period. */
  readonly selectedPeriod: Computed<TimeRangePeriod>;
  /** Selects a period (custom shows the bounds inputs). */
  readonly onSelectPeriod: (period: TimeRangePeriod) => void;
  /** Applies custom bounds entered in the picker. */
  readonly onApplyCustom: (start: string, end: string) => void;
  /** Completion status buttons to render. */
  readonly statusOptions: ReadonlyArray<{ value: CompletionStatus; label: string }>;
  /** Selected completion status. */
  readonly status: Computed<CompletionStatus>;
  /** Selects a completion status. */
  readonly onSelectStatus: (status: CompletionStatus) => void;
  /** Known context names for the chips. */
  readonly contexts: Computed<string[]>;
  /** Selected contexts; empty selects all. */
  readonly selectedContexts: Computed<string[]>;
  /** Toggles a context chip. */
  readonly onToggleContext: (context: string) => void;
  /** Known tag names for the chips. */
  readonly tags: Computed<string[]>;
  /** Selected tags; empty selects all. */
  readonly selectedTags: Computed<string[]>;
  /** Toggles a tag chip. */
  readonly onToggleTag: (tag: string) => void;
}

/** Builds the period picker: option buttons plus the custom bounds form. */
function periodControls(deps: BoardHeaderDeps): TemplateResult {
  const customStart = signal('');
  const customEnd = signal('');
  const canApply = computed(() => customStart() !== '' && customEnd() !== '');
  const showCustom = computed(() => deps.selectedPeriod() === 'custom');
  return html`<div class="ob-board__periods">
    ${PERIOD_OPTIONS.map((option) => {
      const pressed = computed(() => String(deps.selectedPeriod() === option.value));
      return html`<button
        type="button"
        class="ob-period-button"
        data-period=${option.value}
        aria-pressed=${pressed}
        onclick=${() => deps.onSelectPeriod(option.value)}
      >
        ${option.label}
      </button>`;
    })}
    <div class="ob-board__custom-range" hidden=${showCustom}>
      <label class="ob-board__custom-label"
        >Start
        <input
          type="date"
          class="ob-board__custom-start"
          oninput=${(event: Event) => customStart.set((event.target as HTMLInputElement).value)}
        />
      </label>
      <label class="ob-board__custom-label"
        >End
        <input
          type="date"
          class="ob-board__custom-end"
          oninput=${(event: Event) => customEnd.set((event.target as HTMLInputElement).value)}
        />
      </label>
      <button
        type="button"
        class="ob-board__custom-apply"
        disabled=${computed(() => !canApply())}
        onclick=${() => deps.onApplyCustom(customStart(), customEnd())}
      >
        Apply
      </button>
    </div>
  </div>`;
}

/** Builds the range navigation: prev/next, label, and Today. */
function rangeControls(deps: BoardHeaderDeps): TemplateResult {
  const label = deps.rangeLabel;
  const canShift = deps.canShift;
  return html`<div class="ob-board__range">
    <button
      type="button"
      class="ob-board__range-prev"
      aria-label="Previous period"
      disabled=${computed(() => !canShift())}
      onclick=${() => deps.onShift(-1)}
    >
      ‹
    </button>
    <span class="ob-board__range-label">${label}</span>
    <button
      type="button"
      class="ob-board__range-next"
      aria-label="Next period"
      disabled=${computed(() => !canShift())}
      onclick=${() => deps.onShift(1)}
    >
      ›
    </button>
    ${button({ variant: 'secondary', onclick: deps.onToday, children: 'Today' })}
  </div>`;
}

/** Chip configuration: class, data attribute choice, value, and toggle. */
interface ChipConfig {
  readonly chipClass: string;
  readonly dataName: 'context' | 'tag';
  readonly value: string;
  readonly pressed: Computed<boolean>;
  readonly onToggle: (value: string) => void;
}

/** Builds one toggle chip with a reactive pressed state.
 *
 * Attribute names cannot be interpolated in ordito templates, so the data
 * attribute is chosen between two literal templates.
 */
function chip(config: ChipConfig): TemplateResult {
  const { chipClass, dataName, value, pressed, onToggle } = config;
  const ariaPressed = computed(() => String(pressed()));
  const onclick = () => onToggle(value);
  return dataName === 'context'
    ? html`<button
        type="button"
        class=${chipClass}
        data-context=${value}
        aria-pressed=${ariaPressed}
        onclick=${onclick}
      >
        ${value}
      </button>`
    : html`<button
        type="button"
        class=${chipClass}
        data-tag=${value}
        aria-pressed=${ariaPressed}
        onclick=${onclick}
      >
        ${value}
      </button>`;
}

/** Builds the status buttons, context chips, and tag chips. */
function filterControls(deps: BoardHeaderDeps): TemplateResult {
  const contextNames = deps.contexts;
  const tagNames = deps.tags;
  const selectedContexts = deps.selectedContexts;
  const selectedTags = deps.selectedTags;
  return html`<div class="ob-board__filters">
    <div class="ob-board__status-filters">
      ${deps.statusOptions.map((option) => {
        const pressed = computed(() => deps.status() === option.value);
        return html`<button
          type="button"
          class="ob-status-button"
          data-status=${option.value}
          aria-pressed=${computed(() => String(pressed()))}
          onclick=${() => deps.onSelectStatus(option.value)}
        >
          ${option.label}
        </button>`;
      })}
    </div>
    <div class="ob-context-filters">
      ${keyed(contextNames, { key: (context) => context }, (context) =>
        chip({
          chipClass: 'ob-context-filter',
          dataName: 'context',
          value: context,
          pressed: computed(() => selectedContexts().includes(context)),
          onToggle: deps.onToggleContext,
        }),
      )}
    </div>
    <div class="ob-tag-filters">
      ${keyed(tagNames, { key: (tag) => tag }, (tag) =>
        chip({
          chipClass: 'ob-tag-filter',
          dataName: 'tag',
          value: tag,
          pressed: computed(() => selectedTags().includes(tag)),
          onToggle: deps.onToggleTag,
        }),
      )}
    </div>
  </div>`;
}

/**
 * Builds the board header.
 *
 * @param deps reactive header state and callbacks
 * @return the header template
 */
export function boardHeader(deps: BoardHeaderDeps): TemplateResult {
  return html`<header class="ob-board__header">
    ${rangeControls(deps)} ${periodControls(deps)} ${filterControls(deps)}
  </header>`;
}
