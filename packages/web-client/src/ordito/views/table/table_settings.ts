/**
 * Column configuration UI: a gear button whose popover toggles column
 * visibility; every toggle persists through the preferences endpoint
 * (controller.setColumnVisible). Mirrors the React app's column settings
 * (hooks/use_view_preferences.ts + view_settings_popover).
 */

import { computed, html, signal, type TemplateResult } from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import { OPTIONAL_TABLE_COLUMNS } from './table_columns';
import type { TodoTableController } from './table_grid';

/** Humanizes a column id for the settings list when the spec has no label. */
function labelFor(columnId: string): string {
  return columnId.charAt(0).toUpperCase() + columnId.slice(1);
}

/** Builds the per-column visibility line of the settings popover. */
function columnToggle(
  controller: TodoTableController,
  columnId: string,
  label: string,
): TemplateResult {
  const visibility = controller.grid().columnVisibility[columnId];
  const isOn = computed(() => visibility === undefined || visibility());
  const checked = computed(() => String(isOn()));
  const mark = computed(() => (isOn() ? '\u2611' : '\u2610'));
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
      ${mark} ${label}
    </button>
  </li>`;
}

/** Builds the settings popover body: one toggle per column. */
export function columnSettingsContent(controller: TodoTableController): TemplateResult {
  return html`<div class="table-settings">
    <ul class="table-settings-list">
      ${OPTIONAL_TABLE_COLUMNS.map((column) =>
        columnToggle(controller, column.id, column.label || labelFor(column.id)),
      )}
    </ul>
  </div>`;
}

/**
 * Column settings gear: opens the visibility popover.
 *
 * @param controller the table controller
 * @return a button template
 */
export function columnSettingsButton(controller: TodoTableController): TemplateResult {
  const open = signal(false);
  return popover({
    open,
    onClose: () => open.set(false),
    label: '⚙',
    content: () => columnSettingsContent(controller),
    placement: 'bottom-end',
    class: 'table-popover',
    triggerClass: 'table-settings-button',
  });
}
