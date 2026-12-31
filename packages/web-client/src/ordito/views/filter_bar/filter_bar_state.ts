/**
 * Filter-bar state: module-level signals and actions.
 *
 * The filter bar is shared chrome, so its state lives at module scope:
 * filter state (status, time range, tracking, tags, contexts, anchor
 * date), the view-mode signal the host maps onto islands vs the React
 * graph view, and the table-column selection. Filter fields persist
 * through a coalescing debounced writer to the user-preferences endpoint
 * (same keys the React use_filter_preferences/use_view_preferences use);
 * column visibility persists through the ordito table's own mechanism
 * (views/table/table_preferences.ts).
 *
 * INTEGRATION CONTRACT: the host wires `viewMode` to the content area —
 * 'kanban'/'table' render ordito islands, 'graph' renders the React
 * TodoGraph. Content views derive their query range from
 * `deriveDateRange(currentDate(), timeRange())` and apply `status()`,
 * `timeTracking()`, `selectedTags()`, and `selectedContexts()` themselves
 * (empty tag/context selections mean "no filter"). Setters persist
 * automatically. `timeZone` hydration is async (profile fetch): mount the
 * island views that do date math after hydration or re-read the signal
 * reactively.
 */

import { signal, type Resource, type Signal } from '@orditojs/core';

import { getSystemTimeZone } from '@eddo/core-client';
import { type ViewMode } from '@eddo/core-shared';

import { contextsResource, tagsResource } from '../../todo_resources';
import { DEFAULT_OPTIONAL_TABLE_COLUMNS, serializeTableColumnIds } from '../table/table_columns';
import { saveTableColumnIds } from '../table/table_preferences';
import type {
  CompletionStatus,
  StoredFilterPreferences,
  TimeRange,
  TimeTrackingStatus,
} from './filter_bar_types';
import {
  createPreferenceWriter,
  fetchFilterPreferences,
  type PreferenceWriter,
} from './filter_preferences';
import { canNavigate, navigatePeriod } from './period_navigation';

/** Tracks user actions while an asynchronous preference load is in flight. */
interface InteractionTracker {
  revision: number;
}

const interactionTrackers = new WeakMap<FilterBarState, InteractionTracker>();

/** Invalidates an in-flight hydration after a user action or reset. */
function bumpInteraction(state: FilterBarState): void {
  const tracker = interactionTrackers.get(state);
  if (tracker !== undefined) tracker.revision += 1;
}

/** Status values accepted from stored preferences. */
const STATUS_VALUES: readonly string[] = ['all', 'incomplete', 'completed'];

/** Time-tracking values accepted from stored preferences. */
const TRACKING_VALUES: readonly string[] = ['all', 'tracking', 'not-tracking'];

/** Time-range period values accepted from stored preferences. */
const RANGE_TYPE_VALUES: readonly string[] = [
  'current-day',
  'current-week',
  'current-month',
  'current-year',
  'all-time',
  'custom',
];

/** View-mode values accepted from stored preferences. */
const VIEW_MODE_VALUES: readonly string[] = ['kanban', 'table', 'graph'];

/** Default visible optional columns when no stored preference exists. */
const DEFAULT_TABLE_COLUMNS: readonly string[] = serializeTableColumnIds(
  DEFAULT_OPTIONAL_TABLE_COLUMNS,
);

/** Type guard for stored status values. */
function asStatus(value: string | undefined): CompletionStatus | undefined {
  return STATUS_VALUES.includes(value ?? '') ? (value as CompletionStatus) : undefined;
}

/** Type guard for stored time-tracking values. */
function asTracking(value: string | undefined): TimeTrackingStatus | undefined {
  return TRACKING_VALUES.includes(value ?? '') ? (value as TimeTrackingStatus) : undefined;
}

/** Type guard for stored view-mode values. */
function asViewMode(value: string | undefined): ViewMode | undefined {
  return VIEW_MODE_VALUES.includes(value ?? '') ? (value as ViewMode) : undefined;
}

/** Validates a stored time range; incomplete custom bounds stay as-is. */
function asTimeRange(value: StoredFilterPreferences['selectedTimeRange']): TimeRange | undefined {
  if (!value || !RANGE_TYPE_VALUES.includes(value.type)) return undefined;
  return value;
}

/** Filter-bar reactive state and actions. */
export interface FilterBarState {
  readonly status: Signal<CompletionStatus>;
  readonly timeTracking: Signal<TimeTrackingStatus>;
  readonly timeRange: Signal<TimeRange>;
  readonly currentDate: Signal<Date>;
  readonly selectedTags: Signal<string[]>;
  readonly selectedContexts: Signal<string[]>;
  readonly viewMode: Signal<ViewMode>;
  readonly tableColumns: Signal<string[]>;
  readonly timeZone: Signal<string>;
  readonly contexts: Resource<string[]>;
  readonly tags: Resource<string[]>;
  readonly writer: PreferenceWriter;
  setStatus(status: CompletionStatus): void;
  setTimeTracking(status: TimeTrackingStatus): void;
  setTimeRange(range: TimeRange): void;
  setCurrentDate(date: Date): void;
  navigate(direction: 'prev' | 'next'): void;
  resetToToday(): void;
  toggleTag(tag: string): void;
  clearTags(): void;
  toggleContext(context: string): void;
  clearContexts(): void;
  setViewMode(mode: ViewMode): void;
  setVisibleColumns(columns: readonly string[]): void;
}

/** Signal bundle produced by {@link createFilterSignals}. */
interface FilterSignals {
  readonly writer: PreferenceWriter;
  readonly status: Signal<CompletionStatus>;
  readonly timeTracking: Signal<TimeTrackingStatus>;
  readonly timeRange: Signal<TimeRange>;
  readonly currentDate: Signal<Date>;
  readonly selectedTags: Signal<string[]>;
  readonly selectedContexts: Signal<string[]>;
  readonly viewMode: Signal<ViewMode>;
  readonly tableColumns: Signal<string[]>;
  readonly timeZone: Signal<string>;
  readonly contexts: Resource<string[]>;
  readonly tags: Resource<string[]>;
}

/** Creates the writer, signals, and suggestion resources. */
function createFilterSignals(): FilterSignals {
  return {
    writer: createPreferenceWriter(),
    status: signal<CompletionStatus>('all'),
    timeTracking: signal<TimeTrackingStatus>('all'),
    timeRange: signal<TimeRange>({ type: 'current-week' }),
    currentDate: signal<Date>(new Date()),
    selectedTags: signal<string[]>([]),
    selectedContexts: signal<string[]>([]),
    viewMode: signal<ViewMode>('table'),
    tableColumns: signal<string[]>([...DEFAULT_TABLE_COLUMNS]),
    timeZone: signal<string>(getSystemTimeZone()),
    contexts: contextsResource(),
    tags: tagsResource(),
  };
}

/** Builds a chip-toggle action for one selection field. */
function createToggleAction(
  target: Signal<string[]>,
  writer: PreferenceWriter,
  field: 'selectedTags' | 'selectedContexts',
  onInteraction: () => void,
): (value: string) => void {
  return (value: string): void => {
    onInteraction();
    const next = target().includes(value)
      ? target().filter((entry) => entry !== value)
      : [...target(), value];
    target.set(next);
    writer.queue({ [field]: next });
  };
}

/** Builds the single-choice setters bound to the writer. */
function createChoiceActions(
  signals: FilterSignals,
  onInteraction: () => void,
): Pick<
  FilterBarState,
  'setStatus' | 'setTimeTracking' | 'setTimeRange' | 'setCurrentDate' | 'setViewMode'
> {
  const { writer } = signals;
  return {
    setStatus: (next) => {
      onInteraction();
      signals.status.set(next);
      writer.queue({ selectedStatus: next });
    },
    setTimeTracking: (next) => {
      onInteraction();
      signals.timeTracking.set(next);
      writer.queue({ selectedTimeTracking: next });
    },
    setTimeRange: (range) => {
      onInteraction();
      signals.timeRange.set(range);
      writer.queue({ selectedTimeRange: range });
    },
    setCurrentDate: (date) => {
      onInteraction();
      signals.currentDate.set(date);
      writer.queue({ currentDate: date.toISOString() });
    },
    setViewMode: (mode) => {
      onInteraction();
      signals.viewMode.set(mode);
      writer.queue({ viewMode: mode });
    },
  };
}

/** Builds the chip-selection setters bound to the writer. */
function createChipActions(
  signals: FilterSignals,
  onInteraction: () => void,
): Pick<FilterBarState, 'toggleTag' | 'clearTags' | 'toggleContext' | 'clearContexts'> {
  const { writer } = signals;
  const toggleTag = createToggleAction(signals.selectedTags, writer, 'selectedTags', onInteraction);
  const toggleContext = createToggleAction(
    signals.selectedContexts,
    writer,
    'selectedContexts',
    onInteraction,
  );
  return {
    toggleTag,
    clearTags: () => {
      onInteraction();
      signals.selectedTags.set([]);
      writer.queue({ selectedTags: [] });
    },
    toggleContext,
    clearContexts: () => {
      onInteraction();
      signals.selectedContexts.set([]);
      writer.queue({ selectedContexts: [] });
    },
  };
}

/** Builds the navigation and column setters. */
function createNavigationActions(
  signals: FilterSignals,
  onInteraction: () => void,
): Pick<FilterBarState, 'navigate' | 'resetToToday' | 'setVisibleColumns'> {
  return {
    navigate: (direction) => {
      if (!canNavigate(signals.timeRange())) return;
      onInteraction();
      const next = navigatePeriod(signals.currentDate(), signals.timeRange(), direction);
      signals.currentDate.set(next);
      signals.writer.queue({ currentDate: next.toISOString() });
    },
    resetToToday: () => {
      onInteraction();
      const today = new Date();
      signals.currentDate.set(today);
      signals.writer.queue({ currentDate: today.toISOString() });
    },
    setVisibleColumns: (columns) => {
      onInteraction();
      signals.tableColumns.set([...columns]);
      void saveTableColumnIds(columns).catch(() => undefined);
    },
  };
}

/** Creates the state singleton: signals plus bound action closures. */
export function createFilterBarState(): FilterBarState {
  const signals = createFilterSignals();
  const tracker: InteractionTracker = { revision: 0 };
  const onInteraction = (): void => {
    tracker.revision += 1;
  };
  const state: FilterBarState = {
    ...signals,
    ...createChoiceActions(signals, onInteraction),
    ...createChipActions(signals, onInteraction),
    ...createNavigationActions(signals, onInteraction),
  };
  interactionTrackers.set(state, tracker);
  return state;
}

/** The module-level state singleton shared by every mount. */
export const filterBar: FilterBarState = createFilterBarState();

/** Applies the stored choice filters (status, tracking, range, mode). */
function hydrateChoices(state: FilterBarState, prefs: StoredFilterPreferences): void {
  if (prefs.selectedTags) state.selectedTags.set(prefs.selectedTags);
  if (prefs.selectedContexts) state.selectedContexts.set(prefs.selectedContexts);
  const storedStatus = asStatus(prefs.selectedStatus);
  if (storedStatus) state.status.set(storedStatus);
  const storedTracking = asTracking(prefs.selectedTimeTracking);
  if (storedTracking) state.timeTracking.set(storedTracking);
  const storedRange = asTimeRange(prefs.selectedTimeRange);
  if (storedRange) state.timeRange.set(storedRange);
  const storedMode = asViewMode(prefs.viewMode);
  if (storedMode) state.viewMode.set(storedMode);
}

/** Applies the stored navigation and column preferences. */
function hydrateNavigationAndColumns(state: FilterBarState, prefs: StoredFilterPreferences): void {
  if (prefs.currentDate) {
    const date = new Date(prefs.currentDate);
    if (!Number.isNaN(date.getTime())) state.currentDate.set(date);
  }
  if (prefs.tableColumns) {
    state.tableColumns.set(serializeTableColumnIds(prefs.tableColumns));
  }
  if (prefs.timezone) state.timeZone.set(prefs.timezone);
}

/**
 * Applies stored preferences to the signals without writing back.
 *
 * Invalid stored values fall back to the defaults, mirroring the React
 * extractors in hooks/use_filter_preferences_helpers.ts. The anchor date
 * falls back to now when unparsable.
 *
 * @param state the state to hydrate
 * @param prefs the stored preferences (null entries leave defaults)
 */
export function hydrateFilterBar(
  state: FilterBarState,
  prefs: StoredFilterPreferences | null,
): void {
  bumpInteraction(state);
  state.writer.cancel();
  if (!prefs) return;
  hydrateChoices(state, prefs);
  hydrateNavigationAndColumns(state, prefs);
}

/**
 * Loads and applies stored preferences.
 *
 * @param state the state to hydrate
 * A late response is ignored when the user has already changed a setting.
 *
 * @return true when loading succeeded or was superseded, false on fetch failure
 */
export async function loadFilterBarPreferences(state: FilterBarState): Promise<boolean> {
  const tracker = interactionTrackers.get(state);
  const revision = tracker?.revision ?? 0;
  try {
    const prefs = await fetchFilterPreferences();
    if (tracker !== undefined && tracker.revision !== revision) return true;
    hydrateFilterBar(state, prefs);
    return true;
  } catch {
    return false;
  }
}

/**
 * Restores every signal to its default and drops pending writes.
 * For tests and teardown; production mounts never call it.
 */
export function resetFilterBarState(state: FilterBarState = filterBar): void {
  bumpInteraction(state);
  state.writer.cancel();
  state.status.set('all');
  state.timeTracking.set('all');
  state.timeRange.set({ type: 'current-week' });
  state.currentDate.set(new Date());
  state.selectedTags.set([]);
  state.selectedContexts.set([]);
  state.viewMode.set('table');
  state.tableColumns.set([...DEFAULT_TABLE_COLUMNS]);
  state.timeZone.set(getSystemTimeZone());
}
