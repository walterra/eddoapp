/**
 * Ordito filter bar view.
 *
 * Port of the React TodoFilters toolbar (src/components/todo_filters.tsx):
 * add-todo trigger, period navigation with arrow-key support, time-range /
 * status / time-tracking dropdowns, tag and context chip filters, and the
 * view settings (view-mode switch + table-column picker). State is owned by
 * filter_bar_state.ts (module-level signals); persistence lives in
 * filter_preferences.ts. Mount hydrates stored preferences once, refreshes
 * the tag/context suggestion resources, and starts the debounced write-back.
 *
 * The host contract (view-mode signal ↔ islands vs React graph, timezone
 * bridge, persistence keys) is documented in filter_bar_state.ts.
 */

import {
  computed,
  effectScope,
  html,
  mount as mountTemplate,
  type TemplateResult,
} from '@orditojs/core';

import { ensureObStyles } from '../ob_styles';
import type { TodoFormPopoverHandle, TodoFormPopoverOptions } from '../todo_form/todo_form_popover';
import { addTodoTrigger } from './add_todo_trigger';
import { contextFilter, tagFilter } from './chip_filters';
import { filterBar, loadFilterBarPreferences, type FilterBarState } from './filter_bar_state';
import { statusFilter, timeTrackingFilter } from './filter_controls';
import { wirePeriodNavigationKeys } from './period_keys';
import { periodNavigation } from './period_navigation_control';
import { timeRangeFilter } from './time_range_control';
import { tableColumnsControl, viewModeSwitch } from './view_settings';

/** Dependency bundle the template binds against. */
export interface FilterBarDeps {
  /** The state singleton (defaults to the module-level filterBar). */
  readonly state?: FilterBarState;
  /** Injectable popover opener for the add-todo trigger (tests). */
  readonly openPopover?: (options: TodoFormPopoverOptions) => TodoFormPopoverHandle;
}

/** Builds the filter-bar template from reactive state. */
export function filterBarTemplate(deps: FilterBarDeps = {}): TemplateResult {
  const state = deps.state ?? filterBar;
  const navigate = (direction: 'prev' | 'next' | 'reset'): void => {
    if (direction === 'reset') state.resetToToday();
    else state.navigate(direction);
  };
  return html`<div class="ob-filter-bar">
    ${addTodoTrigger({ openPopover: deps.openPopover, timeZone: () => state.timeZone() })}
    ${periodNavigation({
      currentDate: computed(() => state.currentDate()),
      timeRange: computed(() => state.timeRange()),
      onNavigate: navigate,
    })}
    <div class="ob-filter-bar__filters">
      ${timeRangeFilter(
        computed(() => state.timeRange()),
        state.setTimeRange,
        (start, end) => state.setTimeRange({ type: 'custom', startDate: start, endDate: end }),
      )}
      ${statusFilter(
        computed(() => state.status()),
        state.setStatus,
      )}
      ${timeTrackingFilter(
        computed(() => state.timeTracking()),
        state.setTimeTracking,
      )}
      ${contextFilter({
        available: computed(() => state.contexts().data ?? []),
        selected: computed(() => state.selectedContexts()),
        onToggle: state.toggleContext,
        onClear: state.clearContexts,
      })}
      ${tagFilter({
        available: computed(() => state.tags().data ?? []),
        selected: computed(() => state.selectedTags()),
        onToggle: state.toggleTag,
        onClear: state.clearTags,
      })}
    </div>
    <div class="ob-filter-bar__settings">
      ${viewModeSwitch(state)} ${tableColumnsControl(state)}
    </div>
  </div>`;
}

/** Refreshes suggestion resources and loads stored preferences once. */
function startFilterBar(state: FilterBarState): void {
  void state.contexts.refresh();
  void state.tags.refresh();
  void loadFilterBarPreferences(state);
}

/**
 * Mounts the filter bar into a container (island entry point).
 *
 * @param container the element the bar renders into
 * @param deps optional state/opener overrides
 * @return dispose function tearing down the template, keys, scope, and
 *   pending preference writes
 */
export function mountFilterBar(container: Element, deps: FilterBarDeps = {}): () => void {
  ensureObStyles();
  const state = deps.state ?? filterBar;
  const scope = effectScope();
  let disposeTemplate: (() => void) | undefined;
  let disposeKeys: (() => void) | undefined;
  scope.run(() => {
    disposeTemplate = mountTemplate(filterBarTemplate({ ...deps, state }), container);
    disposeKeys = wirePeriodNavigationKeys(state.timeRange, (direction) =>
      state.navigate(direction),
    );
  });
  startFilterBar(state);
  return () => {
    disposeTemplate?.();
    disposeKeys?.();
    state.writer.cancel();
    scope.dispose();
    container.replaceChildren();
  };
}

export type { FilterBarState };
