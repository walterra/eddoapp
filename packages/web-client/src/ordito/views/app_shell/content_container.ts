/**
 * Content container: mounts the active todo view (board, table, or graph)
 * into one container element and keeps it in sync with the filter bar.
 *
 * Replaces the React OrditoIslandMarker + island_settings bridge: an
 * effect watches `viewMode` and the range signals (currentDate,
 * selectedTimeRange, timeZone) and re-renders the container whenever the
 * composed key changes. Island modes dispose + remount on every change
 * (the islands read their settings as a mount-time snapshot, matching the
 * React re-key semantics); the graph mode keys only on viewMode because
 * the React graph consumes the filter signals as live props (the adapter
 * updates it in place through the computed props source).
 */

import {
  adapt,
  computed,
  effect,
  effectScope,
  type Computed,
  type TemplateResult,
} from '@orditojs/core';

import type { ViewMode } from '@eddo/core-shared';

import { mountOrditoIslands } from '../../shell/ordito_islands';
import { filterBar } from '../filter_bar/filter_bar_state';
import { createGraphSlot, type GraphSlotProps } from '../graph_slot/graph_slot';
import { setOrditoIslandSettings } from '../island_settings';

// Registers the migrated ordito islands (todo-board, todo-table); the view
// chunks themselves load lazily on first marker mount.
import '../islands';

/** The island name each content view mode mounts. */
const ISLAND_BY_MODE: Partial<Record<ViewMode, string>> = {
  kanban: 'todo-board',
  table: 'todo-table',
};

/** Serialized range/timezone signature the island key derives from. */
function islandKey(): string {
  const range = filterBar.timeRange();
  return [
    filterBar.currentDate().toISOString(),
    filterBar.timeZone(),
    range.type,
    range.startDate ?? '',
    range.endDate ?? '',
  ].join('|');
}

/**
 * Publishes the host settings snapshot the island loaders read before
 * importing their view chunk (island_settings contract).
 */
function publishSettings(): void {
  setOrditoIslandSettings({
    now: filterBar.currentDate(),
    selectedTimeRange: filterBar.timeRange(),
    timeZone: filterBar.timeZone(),
  });
}

/** Mounts an ordito island into the container; returns its teardown. */
function mountIsland(container: HTMLElement, mode: 'kanban' | 'table'): () => void {
  const marker = document.createElement('div');
  marker.dataset.orditoIsland = ISLAND_BY_MODE[mode] ?? 'todo-board';
  container.replaceChildren(marker);
  publishSettings();
  const disposeScan = mountOrditoIslands(marker);
  return (): void => {
    disposeScan();
    marker.remove();
  };
}

/** Builds the reactive GraphSlotProps source over the filter-bar signals. */
function graphPropsSource(): Computed<GraphSlotProps> {
  return computed<GraphSlotProps>(() => ({
    currentDate: filterBar.currentDate(),
    selectedContexts: filterBar.selectedContexts(),
    selectedStatus: filterBar.status(),
    selectedTags: filterBar.selectedTags(),
    selectedTimeRange: filterBar.timeRange(),
    selectedTimeTracking: filterBar.timeTracking(),
    timeZone: filterBar.timeZone(),
  }));
}

/** Mounts the React graph (via the ordito adapter) into the container. */
function mountGraph(container: HTMLElement): () => void {
  const scope = effectScope();
  let result: TemplateResult | undefined;
  scope.run(() => {
    const adapted = adapt<GraphSlotProps>(createGraphSlot());
    result = adapted(graphPropsSource());
    container.replaceChildren();
    container.append(...result.fragment.childNodes);
  });
  const owned = result as TemplateResult;
  return (): void => {
    scope.dispose();
    owned.dispose();
  };
}

/** One live content render; the effect swaps these as signals change. */
interface ContentMount {
  dispose(): void;
}

/** Chooses and mounts the render for the current view mode. */
function renderMode(container: HTMLElement, mode: ViewMode): ContentMount {
  if (mode === 'graph') return { dispose: mountGraph(container) };
  const islandMode = ISLAND_BY_MODE[mode] === undefined ? 'table' : (mode as 'kanban' | 'table');
  return { dispose: mountIsland(container, islandMode) };
}

/**
 * Mounts the content container into `container` and keeps the active view
 * in sync with the filter-bar signals.
 *
 * @param container the element the active view renders into
 * @return disposer disposing the current view and the watch effect
 */
export function mountContentContainer(container: HTMLElement): () => void {
  const scope = effectScope();
  let current: ContentMount | undefined;
  let currentKey = '';
  scope.run(() => {
    effect(() => {
      const mode = filterBar.viewMode();
      // Graph mode keys only on the mode: prop changes flow into the React
      // graph through the computed props source, no remount.
      const key = mode === 'graph' ? 'graph' : `${mode}|${islandKey()}`;
      if (key === currentKey) return;
      currentKey = key;
      current?.dispose();
      current = renderMode(container, mode);
    });
  });
  return (): void => {
    scope.dispose();
    current?.dispose();
  };
}
