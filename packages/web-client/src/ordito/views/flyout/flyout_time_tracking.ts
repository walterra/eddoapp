/**
 * Time-tracking section for the ordito flyout (view mode).
 *
 * Port of the React TimeTrackingView (components/time_tracking_view.tsx):
 * a collapsible summary (total duration, active-session pulse, session
 * count) over per-session cards, or a dash placeholder when no entries
 * exist. Sessions sort newest-first; durations come from getActiveDuration.
 */

import { computed, html, signal, type TemplateResult } from '@orditojs/core';
import { ChevronDownIcon, ChevronUpIcon } from '@orditojs/icons';

import { getActiveDuration, getFormattedDuration } from '@eddo/core-client';

/** Label styling matching the other flyout field headers. */
const LABEL_CLASS =
  'text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide';

/** Dash placeholder for an empty section. */
const EMPTY = '—';

/** One recorded tracking session. */
interface TrackingSession {
  readonly from: string;
  readonly to: string | null;
}

/** Formats a session boundary as a locale timestamp. */
function formatSessionTime(value: string): string {
  return new Date(value).toLocaleString();
}

/** Duration of a millisecond span in ms; unparseable spans report zero. */
function safeDuration(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

/** Sorts session entries newest-first. */
function buildSessions(active: Record<string, string | null>): TrackingSession[] {
  return Object.entries(active)
    .map(([from, to]) => ({ from, to }))
    .sort((a, b) => new Date(b.from).getTime() - new Date(a.from).getTime());
}

/** One session card: status, duration, start and end lines. */
function sessionCard(session: TrackingSession): TemplateResult {
  const status = session.to === null ? 'Active' : 'Completed';
  const end = session.to === null ? 'In progress' : formatSessionTime(session.to);
  const duration = safeDuration(getActiveDuration({ [session.from]: session.to }));
  return html`<div
    class="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-700 dark:border-neutral-600 dark:bg-neutral-900/50 dark:text-neutral-300"
    ><div class="flex items-center justify-between"
      ><span class="font-medium">${status}</span> <span>${getFormattedDuration(duration) || '0m'}</span></div
    >
    <div class="mt-1 text-neutral-500"
      ><div>Start: ${formatSessionTime(session.from)}</div>
      <div>End: ${end}</div></div
    ></div
  ></div>`;
}

/** Reactive inputs of the collapsible summary row. */
interface SummaryInputs {
  readonly expanded: () => boolean;
  readonly hasActive: () => boolean;
  readonly sessionCount: () => number;
  readonly totalMs: () => number;
}

/** The collapsible summary row: total, active pulse, session count, chevron. */
function summaryButton(inputs: SummaryInputs, onToggle: () => void): TemplateResult {
  const total = computed(() => getFormattedDuration(inputs.totalMs()) || '0m');
  // A reactive slot stringifies a lone TemplateResult; the icon travels in
  // an array slot so the runtime re-inserts nodes on every swap.
  const chevron = computed(() => [
    (inputs.expanded() ? ChevronUpIcon : ChevronDownIcon)({ size: '1.1em' }),
  ]);
  const count = computed(
    () => `${inputs.sessionCount()} session${inputs.sessionCount() === 1 ? '' : 's'}`,
  );
  return html`<button
    type="button"
    class="flex w-full items-center justify-between rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-left transition-colors hover:bg-neutral-100 dark:border-neutral-600 dark:bg-neutral-900/50 dark:hover:bg-neutral-800"
    onclick=${onToggle}
  >
    <span class="flex items-center gap-3"
      ><span class="text-sm font-medium text-neutral-700 dark:text-neutral-300">Total</span>
      <span class="text-sm font-semibold text-neutral-900 dark:text-white">${total}</span>
      <span
        hidden="${computed(() => (inputs.hasActive() ? undefined : 'true'))}"
        class="inline-flex h-2 w-2 animate-pulse rounded-full bg-green-500"
      ></span
      ><span class="text-xs text-neutral-500">${count}</span></span
    >${chevron}
  </button>`;
}

/** The Time Tracking section: dash when empty, collapsible sessions otherwise. */
export function timeTrackingSection(active: Record<string, string | null>): TemplateResult {
  const sessions = computed(() => buildSessions(active));
  const totalMs = computed(() => safeDuration(getActiveDuration(active)));
  const hasActive = computed(() => sessions().some((session) => session.to === null));
  const expanded = signal<boolean>(false);
  const cards = computed(() =>
    expanded() ? sessions().map((session) => sessionCard(session)) : [],
  );
  const noSessions = computed(() => sessions().length === 0);
  return html`<div data-testid="flyout-time-tracking"
    ><div class=${LABEL_CLASS}>Time Tracking</div>
    <div class="mt-1 text-sm text-neutral-900 dark:text-white" hidden="${computed(() =>
      noSessions() ? undefined : 'true',
    )}"
      >${EMPTY}</div
    >
    <div class="mt-2 space-y-2" hidden="${computed(() => (noSessions() ? 'true' : undefined))}"
      >${summaryButton(
        {
          expanded: computed(() => expanded()),
          hasActive,
          sessionCount: computed(() => sessions().length),
          totalMs,
        },
        (): void => expanded.set(!expanded()),
      )}${cards}</div
    ></div
  ></div>`;
}
