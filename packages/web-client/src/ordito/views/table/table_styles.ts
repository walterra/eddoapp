/**
 * Density and cell-chrome rules for the ordito todo table.
 *
 * Additive layer over ob_styles.ts: every rule scopes under `.todo-table`
 * and translates the React reference table's metrics onto the ordito grid
 * (td `px-2 py-1` cell padding, text-xs cell font, borderless cell
 * triggers, TagDisplay pill chips, dense icon-button actions). The rules
 * out-specify the kit's `.oc-*__trigger` chrome and the table-section
 * trigger borders from ob_styles.ts without editing either source.
 * Injected once, keyed by element id (the ob_styles.ts pattern).
 */

/** Id of the injected <style> element; the idempotency key. */
export const TABLE_STYLE_ID = 'ordito-table-styles';

/** Density rules: cell metrics, trigger chrome, tag chips, action affordance. */
const TABLE_DENSITY = `
.todo-table .table-cell-wrap { padding: 4px 8px; }
.todo-table .table-row { font-size: 0.75rem; min-height: 36px; box-sizing: border-box; }
.todo-table .table-row--child { font-size: 0.75rem; }
.todo-table .table-selection-cell { display: flex; flex-shrink: 0; align-items: center; width: 28px; }
.todo-table .table-settings-cell { display: flex; flex-shrink: 0; margin-left: auto; }
.todo-table .table-settings-cell .table-settings-button { margin-left: 0; }
.todo-table .table-group-cell { display: flex; align-items: center; gap: 8px; }
.todo-table .cell-tags.oc-popover__trigger,
.todo-table .cell-subtasks.oc-popover__trigger { border: none; background: transparent; padding: 2px 4px; margin: 0 -4px; border-radius: 4px; font-size: 0.75rem; color: inherit; }
.todo-table .cell-tags.oc-popover__trigger:hover,
.todo-table .cell-subtasks.oc-popover__trigger:hover { background: var(--ob-surface-hover); color: var(--ob-text); }
.todo-table .cell-tags--empty.oc-popover__trigger { color: var(--ob-text-muted); }
.todo-table .cell-tags.oc-popover__trigger { white-space: normal; overflow: visible; }
.todo-table .table-tag-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.todo-table .table-tag-chip { display: inline-flex; align-items: center; border-radius: 9999px; background: var(--ob-active-bg); color: var(--ob-active-fg); padding: 2px 6px; font-size: 0.75rem; font-weight: 500; }
.todo-table .table-tag-chip--more { background: var(--ob-surface-hover); color: var(--ob-text-muted); }
.todo-table .table-actions-cell .oc-dropdown__trigger { border: none; background: transparent; padding: 4px; border-radius: 6px; font-size: 1rem; line-height: 1.1; color: var(--ob-text-muted); }
.todo-table .table-actions-cell .oc-dropdown__trigger:hover { background: var(--ob-surface-hover); color: var(--ob-text); }
`;

/** Complete table-density stylesheet. */
export const tableStyles: string = TABLE_DENSITY;

/** Whether the density stylesheet is currently present in the document head. */
export function hasTableStyles(): boolean {
  return document.getElementById(TABLE_STYLE_ID) !== null;
}

/**
 * Injects the table-density stylesheet into <head> once.
 * Calling it again is a no-op while the tag is present.
 */
export function ensureTableStyles(): void {
  if (hasTableStyles()) return;
  const style = document.createElement('style');
  style.id = TABLE_STYLE_ID;
  style.textContent = tableStyles;
  document.head.append(style);
}
