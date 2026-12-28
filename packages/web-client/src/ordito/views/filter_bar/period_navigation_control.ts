/**
 * Period navigation control for the ordito filter bar.
 *
 * React parity: PeriodNavigation (src/components/todo_filters_navigation.tsx):
 * prev/next arrows, the period label as a "return to current period" reset
 * button, hidden entirely for all-time. The trigger is a callback so the
 * view can reuse it for the arrow-key navigation too.
 */

import { computed, html, type Computed, type TemplateResult } from '@orditojs/core';

import type { TimeRange } from './filter_bar_types';
import { canNavigate, getPeriodLabel } from './period_navigation';

/** Navigation inputs for the control. */
export interface PeriodNavDeps {
  /** The anchor date the period labels and ranges derive from. */
  readonly currentDate: Computed<Date>;
  /** The selected time range. */
  readonly timeRange: Computed<TimeRange>;
  /** Navigates one period; 'reset' jumps back to today. */
  readonly onNavigate: (direction: 'prev' | 'next' | 'reset') => void;
}

/** Builds the prev/label/next navigation control. */
export function periodNavigation(deps: PeriodNavDeps): TemplateResult {
  const label = computed(() => getPeriodLabel(deps.currentDate(), deps.timeRange()));
  const show = computed(() => canNavigate(deps.timeRange()));
  return html`<div class="ob-period-nav" hidden=${computed(() => !show())}>
    <button
      type="button"
      class="ob-period-nav__prev"
      aria-label="Previous period"
      onclick=${() => deps.onNavigate('prev')}
    >
      ‹
    </button>
    <button
      type="button"
      class="ob-period-nav__label"
      title="Return to current period"
      onclick=${() => deps.onNavigate('reset')}
    >
      ${label}
    </button>
    <button
      type="button"
      class="ob-period-nav__next"
      aria-label="Next period"
      onclick=${() => deps.onNavigate('next')}
    >
      ›
    </button>
  </div>`;
}
