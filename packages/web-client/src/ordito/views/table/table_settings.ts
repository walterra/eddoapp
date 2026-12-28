/**
 * Column configuration UI: a gear button whose popover toggles column
 * visibility; every toggle persists through the preferences endpoint
 * (controller.setColumnVisible). Mirrors the React app's column settings
 * (hooks/use_view_preferences.ts + view_settings_popover).
 */

import { computed, html, type TemplateResult } from '@orditojs/core';

import type { PopoverManager } from './popovers';
import { TABLE_COLUMNS } from './table_columns';
import type { TodoTableController } from './table_grid';

/** Builds the per-column visibility line of the settings popover. */
function columnToggle(
  controller: TodoTableController,
  columnId: string,
  label: string,
): TemplateResult {
  const visibility = controller.grid().columnVisibility[columnId];
  const isOn = computed(() => visibility === undefined || visibility());
  const checked = computed(() => String(isOn()));
  const className = computed(() =>
    isOn() ? 'table-settings-item table-settings-on' : 'table-settings-item',
  );
  return html`<li>
    <button
      type="button"
      role="checkbox"
      class=${className}
      aria-checked=${checked}
      onclick=${() => controller.setColumnVisible(columnId, !isOn())}
    >
      ${isOn} ${label}
    </button>
  </li>`;
}

/** Builds the settings popover body: one toggle per column. */
export function columnSettingsContent(controller: TodoTableController): TemplateResult {
  return html`<div class="table-settings">
    <ul class="table-settings-list">
      ${TABLE_COLUMNS.map((column) => columnToggle(controller, column.id, column.label || column.id))}
    </ul>
  </div>`;
}

/**
 * Column settings gear: opens the visibility popover.
 *
 * @param controller the table controller
 * @param manager the view's popover manager
 * @return a button template
 */
export function columnSettingsButton(
  controller: TodoTableController,
  manager: PopoverManager,
): TemplateResult {
  return html`<button
    type="button"
    class="table-settings-button"
    title="Columns"
    onclick=${(event: MouseEvent) =>
      manager.open(event.currentTarget as Element, columnSettingsContent(controller), 'bottom-end')}
  >
    ⚙
  </button>`;
}
