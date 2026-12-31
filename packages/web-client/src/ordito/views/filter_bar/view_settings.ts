/**
 * View settings control: view-mode switch plus table-column picker.
 *
 * React parity: ViewSettingsPopover (src/components/view_settings_popover.tsx).
 * The view-mode switch drives the module-level viewMode signal — the
 * integration contract the host maps onto ordito islands ('kanban',
 * 'table') vs the React TodoGraph ('graph'). Column
 * visibility persists through the ordito table's own mechanism
 * (views/table/table_preferences.ts), so the table view restores the
 * same configuration on its next mount.
 */

import { computed, html, type TemplateResult } from '@orditojs/core';

import { type ViewMode } from '@eddo/core-shared';

import { OPTIONAL_TABLE_COLUMNS, toPreferenceTableColumnId } from '../table/table_columns';
import type { FilterBarState } from './filter_bar_state';
import { filterDropdown } from './filter_dropdown';

/** View-mode options with labels (React parity: ViewModeSection). */
export const VIEW_MODE_OPTIONS: readonly { value: ViewMode; label: string }[] = [
  { value: 'kanban', label: 'Kanban' },
  { value: 'table', label: 'Table' },
  { value: 'graph', label: 'Graph' },
];

/** Builds the three-way view-mode switch. */
export function viewModeSwitch(state: FilterBarState): TemplateResult {
  return html`<div class="ob-view-mode" role="group" aria-label="View mode">
    ${VIEW_MODE_OPTIONS.map(
      (option) =>
        html`<button
          type="button"
          class="ob-view-mode__option"
          data-mode=${option.value}
          aria-pressed=${computed(() => String(state.viewMode() === option.value))}
          onclick=${() => state.setViewMode(option.value)}
        >
          ${option.label}
        </button>`,
    )}
  </div>`;
}

/** Removes or adds a column id and persists the new selection. */
function toggleColumn(state: FilterBarState, columnId: string, makeVisible: boolean): void {
  const next = makeVisible
    ? [...state.tableColumns(), columnId]
    : state.tableColumns().filter((id) => id !== columnId);
  state.setVisibleColumns(next);
}

/** Builds one column checkbox row. */
function columnRow(state: FilterBarState, columnId: string, label: string): TemplateResult {
  const checked = computed(() => state.tableColumns().includes(columnId));
  return html`<label class="ob-columns__row">
    <input
      type="checkbox"
      class="ob-columns__checkbox"
      data-column=${columnId}
      checked=${checked}
      onchange=${(event: Event) =>
        toggleColumn(state, columnId, (event.target as HTMLInputElement).checked)}
    />
    ${label}
  </label>`;
}

/**
 * Builds the table-columns dropdown control.
 *
 * @param state the filter-bar state (owns the visible-columns signal)
 * @return the dropdown template
 */
export function tableColumnsControl(state: FilterBarState): TemplateResult {
  const rows = OPTIONAL_TABLE_COLUMNS.map((column) =>
    columnRow(state, toPreferenceTableColumnId(column.id), column.label || column.id),
  );
  return filterDropdown({
    label: 'Columns',
    panel: html`<div class="ob-columns">
      <h3 class="ob-columns__title">Table Columns</h3>
      ${rows}
    </div>`,
  });
}
