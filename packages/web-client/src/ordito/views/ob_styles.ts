/**
 * Stylesheet for the ordito content views (board, filter bar, table).
 *
 * The views render semantic `ob-*`, `table-*`, and `cell-*` classes whose
 * rules ship here as a string export, injected once and keyed by element id
 * (the style_injection.ts pattern). Kit `oc-*` classes are styled by
 * @orditojs/ui-components and are not restyled here. Colors resolve through
 * local `--ob-*` variables that flip with the app's `.dark` class, so the
 * stylesheet works in both themes.
 */

/** Id of the injected <style> element; the idempotency key. */
export const OB_STYLE_ID = 'ordito-ob-styles';

/** View-surface palette: light values on :root, dark values under .dark. */
const OB_PALETTE = `
:root {
  --ob-surface: #ffffff;
  --ob-surface-hover: #f5f5f5;
  --ob-border: #e5e5e5;
  --ob-border-strong: #d4d4d4;
  --ob-text: #171717;
  --ob-text-muted: #737373;
  --ob-active-bg: #dbeafe;
  --ob-active-fg: #1d4ed8;
  --ob-primary: #2563eb;
  --ob-primary-hover: #1d4ed8;
  --ob-accent: #0284c7;
  --ob-danger: #dc2626;
}
.dark {
  --ob-surface: #262626;
  --ob-surface-hover: #333333;
  --ob-border: #404040;
  --ob-border-strong: #525252;
  --ob-text: #e5e5e5;
  --ob-text-muted: #a3a3a3;
  --ob-active-bg: #1e3a8a;
  --ob-active-fg: #93c5fd;
  --ob-primary: #2563eb;
  --ob-primary-hover: #3b82f6;
  --ob-accent: #38bdf8;
  --ob-danger: #f87171;
}
`;

/** Shared interaction rules: feedback transitions and focus rings. */
const OB_INTERACTION = `
.ob-filter-bar button:focus-visible, .ob-filter-bar input:focus-visible, .ob-filter-bar select:focus-visible,
.ob-board button:focus-visible, .ob-board input:focus-visible,
.todo-table button:focus-visible, .todo-table input:focus-visible, .todo-table select:focus-visible,
.ob-subtasks-popover button:focus-visible {
  outline: 2px solid #3b82f6;
  outline-offset: 2px;
}
`;

/** Filter bar: toolbar layout, buttons, dropdown panels, chips, settings. */
const OB_FILTER_BAR = `
.ob-filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px; background: var(--ob-surface); border-bottom: 1px solid var(--ob-border); }
.ob-filter-bar__filters { display: flex; flex: 1; flex-wrap: wrap; align-items: center; gap: 8px; }
.ob-filter-bar__settings { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.ob-add-todo { background: var(--ob-primary); color: #ffffff; border: none; border-radius: 8px; padding: 8px 16px; font-size: 0.875rem; font-weight: 500; cursor: pointer; transition: background-color 200ms; }
.ob-add-todo:hover { background: var(--ob-primary-hover); }
.ob-period-nav { display: inline-flex; align-items: center; gap: 4px; }
.ob-period-nav__prev, .ob-period-nav__next, .ob-period-nav__label { border: none; background: transparent; border-radius: 6px; padding: 6px 8px; font-size: 0.875rem; color: var(--ob-text); cursor: pointer; transition: background-color 200ms; }
.ob-period-nav__prev:hover, .ob-period-nav__next:hover, .ob-period-nav__label:hover { background: var(--ob-surface-hover); }
.ob-period-nav__label { font-weight: 600; }
.ob-filter { position: relative; }
.ob-filter__trigger { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--ob-border-strong); border-radius: 8px; background: var(--ob-surface); color: var(--ob-text); padding: 6px 12px; font-size: 0.875rem; cursor: pointer; transition: background-color 200ms, border-color 200ms; }
.ob-filter__trigger:hover { background: var(--ob-surface-hover); }
.ob-filter--active .ob-filter__trigger { border-color: var(--ob-primary); color: var(--ob-active-fg); }
.ob-filter__count { border-radius: 9999px; background: var(--ob-active-bg); color: var(--ob-active-fg); padding: 0 6px; font-size: 0.75rem; font-weight: 600; }
.ob-filter__backdrop { position: fixed; inset: 0; z-index: 10; }
.ob-filter__panel { position: absolute; top: calc(100% + 4px); left: 0; z-index: 20; min-width: 176px; padding: 4px; border: 1px solid var(--ob-border); border-radius: 8px; background: var(--ob-surface); box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1); }
.ob-filter__options { display: flex; flex-direction: column; }
.ob-filter__option { border: none; background: transparent; border-radius: 6px; padding: 6px 8px; font-size: 0.875rem; text-align: left; color: var(--ob-text); cursor: pointer; transition: background-color 100ms; }
.ob-filter__option:hover { background: var(--ob-surface-hover); }
.ob-filter__option[aria-pressed='true'] { background: var(--ob-active-bg); color: var(--ob-active-fg); font-weight: 500; }
.ob-filter__panel-header { display: flex; align-items: center; justify-content: space-between; padding: 4px 8px; font-size: 0.75rem; font-weight: 600; color: var(--ob-text-muted); }
.ob-filter__clear { border: none; background: transparent; font-size: 0.75rem; color: var(--ob-primary); cursor: pointer; }
.ob-filter__clear:hover { text-decoration: underline; }
.ob-filter__chips { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px 8px; }
.ob-tag-chip, .ob-context-chip { border: none; border-radius: 9999px; background: var(--ob-active-bg); color: var(--ob-active-fg); padding: 2px 10px; font-size: 0.75rem; cursor: pointer; }
.ob-filter__suggestions { display: flex; max-height: 160px; flex-direction: column; overflow-y: auto; padding: 4px; }
.ob-tag-option, .ob-context-option { border: none; background: transparent; border-radius: 6px; padding: 6px 8px; font-size: 0.875rem; text-align: left; color: var(--ob-text); cursor: pointer; transition: background-color 100ms; }
.ob-tag-option:hover, .ob-context-option:hover { background: var(--ob-surface-hover); }
.ob-tag-option[aria-pressed='true'], .ob-context-option[aria-pressed='true'] { background: var(--ob-active-bg); color: var(--ob-active-fg); }
.ob-filter__custom { display: flex; align-items: flex-end; gap: 8px; border-top: 1px solid var(--ob-border); padding: 8px; }
.ob-filter__custom-label, .ob-board__custom-label { display: flex; flex-direction: column; gap: 2px; font-size: 0.75rem; color: var(--ob-text-muted); }
.ob-filter__custom-start, .ob-filter__custom-end, .ob-board__custom-start, .ob-board__custom-end { border: 1px solid var(--ob-border-strong); border-radius: 6px; background: var(--ob-surface); color: var(--ob-text); padding: 4px 6px; font-size: 0.875rem; }
.ob-filter__custom-apply, .ob-board__custom-apply { border: none; border-radius: 6px; background: var(--ob-primary); color: #ffffff; padding: 6px 12px; font-size: 0.875rem; cursor: pointer; }
.ob-filter__custom-apply:disabled, .ob-board__custom-apply:disabled { opacity: 0.5; cursor: not-allowed; }
.ob-view-mode { display: inline-flex; overflow: hidden; border: 1px solid var(--ob-border-strong); border-radius: 8px; }
.ob-view-mode__option { border: none; background: transparent; padding: 6px 10px; font-size: 0.875rem; color: var(--ob-text-muted); cursor: pointer; transition: background-color 200ms, color 200ms; }
.ob-view-mode__option:hover { background: var(--ob-surface-hover); }
.ob-view-mode__option[aria-pressed='true'] { background: var(--ob-active-bg); color: var(--ob-active-fg); font-weight: 500; }
.ob-columns { display: flex; flex-direction: column; padding: 4px; }
.ob-columns__row { display: flex; align-items: center; gap: 8px; border-radius: 6px; padding: 6px 8px; font-size: 0.875rem; color: var(--ob-text); cursor: pointer; }
.ob-columns__row:hover { background: var(--ob-surface-hover); }
.ob-columns__checkbox { accent-color: var(--ob-primary); }
`;

/** Board: header controls, kanban columns, date groups, cards. */
const OB_BOARD = `
.ob-board { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
.ob-board__header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ob-board__range { display: inline-flex; align-items: center; gap: 4px; }
.ob-board__range-prev, .ob-board__range-next { border: none; background: transparent; border-radius: 6px; padding: 6px 10px; font-size: 1rem; color: var(--ob-text); cursor: pointer; transition: background-color 200ms; }
.ob-board__range-prev:hover, .ob-board__range-next:hover { background: var(--ob-surface-hover); }
.ob-board__range-prev:disabled, .ob-board__range-next:disabled { opacity: 0.4; cursor: not-allowed; }
.ob-board__range-label { font-size: 0.875rem; font-weight: 600; color: var(--ob-text); }
.ob-board__periods { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.ob-period-button { border: 1px solid var(--ob-border-strong); border-radius: 6px; background: var(--ob-surface); color: var(--ob-text); padding: 4px 10px; font-size: 0.875rem; cursor: pointer; transition: background-color 200ms; }
.ob-period-button:hover { background: var(--ob-surface-hover); }
.ob-period-button[aria-pressed='true'] { border-color: var(--ob-primary); background: var(--ob-active-bg); color: var(--ob-active-fg); font-weight: 500; }
.ob-board__custom-range { display: flex; align-items: flex-end; gap: 8px; }
.ob-board__filters { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.ob-board__status-filters { display: inline-flex; overflow: hidden; border: 1px solid var(--ob-border-strong); border-radius: 8px; }
.ob-status-button { border: none; background: transparent; padding: 6px 10px; font-size: 0.875rem; color: var(--ob-text-muted); cursor: pointer; transition: background-color 200ms, color 200ms; }
.ob-status-button:hover { background: var(--ob-surface-hover); }
.ob-status-button[aria-pressed='true'] { background: var(--ob-active-bg); color: var(--ob-active-fg); font-weight: 500; }
.ob-context-filters, .ob-tag-filters { display: flex; flex-wrap: wrap; gap: 4px; }
.ob-context-filter, .ob-tag-filter { border: 1px solid var(--ob-border-strong); border-radius: 9999px; background: var(--ob-surface); color: var(--ob-text-muted); padding: 2px 10px; font-size: 0.75rem; cursor: pointer; transition: background-color 200ms; }
.ob-context-filter:hover, .ob-tag-filter:hover { background: var(--ob-surface-hover); }
.ob-context-filter[aria-pressed='true'], .ob-tag-filter[aria-pressed='true'] { border-color: var(--ob-primary); background: var(--ob-active-bg); color: var(--ob-active-fg); }
.ob-board__columns { display: flex; align-items: flex-start; gap: 16px; overflow-x: auto; padding-bottom: 8px; }
.ob-board__column { display: flex; width: 320px; flex-shrink: 0; flex-direction: column; }
.ob-board__column-header { display: flex; align-items: center; gap: 8px; border-bottom: 1px solid var(--ob-border); padding: 8px 4px; }
.ob-board__context-name { flex: 1; margin: 0; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.025em; text-transform: uppercase; color: var(--ob-text); }
.ob-board__column-count { font-size: 0.75rem; color: var(--ob-text-muted); }
.ob-board__duration { font-size: 0.75rem; color: var(--ob-text-muted); font-variant-numeric: tabular-nums; }
.ob-board__date-group { padding: 8px 4px; }
.ob-board__date { display: flex; justify-content: space-between; margin: 0 0 4px; font-size: 0.75rem; font-weight: 500; color: var(--ob-text-muted); }
.ob-board__drop-target { outline: 2px dashed var(--ob-primary); outline-offset: -2px; border-radius: 8px; background: var(--ob-surface-hover); }
.ob-board__empty { padding: 48px 16px; text-align: center; color: var(--ob-text-muted); }
.ob-board__error { display: flex; align-items: center; justify-content: space-between; gap: 8px; border: 1px solid #fecaca; border-radius: 8px; background: #fef2f2; color: #b91c1c; padding: 8px 12px; font-size: 0.875rem; }
.dark .ob-board__error { border-color: #7f1d1d; background: rgb(127 29 29 / 0.25); color: #fca5a5; }
.ob-board__error-dismiss { border: none; background: transparent; font-size: 1rem; color: inherit; cursor: pointer; }
.ob-board__download { align-self: flex-start; font-size: 0.75rem; color: var(--ob-text-muted); }
.ob-board__download:hover { color: var(--ob-primary); }
`;

/** Cards and the subtasks popover opened from a card. */
const OB_CARDS = `
.ob-card { display: flex; list-style: none; align-items: flex-start; gap: 8px; margin: 0 0 4px; border: 1px solid var(--ob-border); border-radius: 8px; background: var(--ob-surface); padding: 8px 12px; cursor: grab; transition: box-shadow 200ms, border-color 200ms; }
.ob-card:hover { border-color: var(--ob-border-strong); box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1); }
.ob-card--grabbed { opacity: 0.5; }
.ob-card--activity { cursor: default; color: var(--ob-text-muted); }
.ob-card__toggle { flex-shrink: 0; border: none; background: transparent; font-size: 1rem; line-height: 1.4; color: var(--ob-text-muted); cursor: pointer; transition: color 200ms; }
.ob-card__toggle:hover { color: var(--ob-primary); }
.ob-card--done .ob-card__toggle { color: #22c55e; }
.ob-card__title { flex: 1; min-width: 0; border: none; background: transparent; padding: 0; font-size: 0.875rem; font-weight: 500; text-align: left; color: var(--ob-text); cursor: pointer; overflow-wrap: anywhere; }
.ob-card__title:hover { text-decoration: underline; }
.ob-card--done .ob-card__title { color: var(--ob-text-muted); text-decoration: line-through; }
.ob-card__subtasks { border: none; border-radius: 6px; background: var(--ob-surface-hover); padding: 2px 6px; font-size: 0.75rem; color: var(--ob-text-muted); cursor: pointer; }
.ob-card__subtasks:hover { background: var(--ob-active-bg); color: var(--ob-active-fg); }
.ob-card__timer-button { border: none; background: transparent; color: var(--ob-text-muted); cursor: pointer; }
.ob-card__timer-button:hover { color: var(--ob-accent); }
.ob-card__timer-button[data-active='true'] { color: var(--ob-accent); }
.ob-card__timer { font-size: 0.75rem; color: var(--ob-accent); font-variant-numeric: tabular-nums; }
.ob-card__link { color: var(--ob-text-muted); text-decoration: none; }
.ob-card__link:hover { color: var(--ob-primary); }
.ob-subtasks-popover { min-width: 220px; }
.ob-subtasks { display: flex; flex-direction: column; gap: 4px; padding: 8px; }
.ob-subtasks__header { display: flex; align-items: center; justify-content: space-between; font-size: 0.75rem; font-weight: 600; color: var(--ob-text-muted); }
.ob-subtasks__item { font-size: 0.875rem; color: var(--ob-text); }
.ob-subtasks__item--done { color: var(--ob-text-muted); text-decoration: line-through; }
`;

/** Table: grid rows and cells, bulk toolbar, pagination, popovers. */
const OB_TABLE = `
.todo-table { display: flex; min-height: 0; flex: 1; flex-direction: column; }
.table-status { padding: 8px 16px; font-size: 0.875rem; color: var(--ob-text-muted); }
.table-retry { align-self: flex-start; margin: 8px 16px; border: 1px solid var(--ob-border-strong); border-radius: 8px; background: var(--ob-surface); color: var(--ob-text); padding: 6px 12px; font-size: 0.875rem; cursor: pointer; }
.table-retry:hover { background: var(--ob-surface-hover); }
.table-toolbar { display: flex; align-items: center; gap: 8px; border-bottom: 1px solid var(--ob-border); background: var(--ob-surface-hover); padding: 8px 16px; font-size: 0.875rem; color: var(--ob-text); }
.table-toolbar-count { font-weight: 600; }
.table-toolbar button { border: 1px solid var(--ob-border-strong); border-radius: 6px; background: var(--ob-surface); color: var(--ob-text); padding: 4px 10px; font-size: 0.875rem; cursor: pointer; transition: background-color 200ms; }
.table-toolbar button:hover { background: var(--ob-surface-hover); }
.table-toolbar-delete { color: var(--ob-danger); }
.table-toolbar-hidden { display: none; }
.table-toolbar-due-label { display: flex; align-items: center; gap: 4px; font-size: 0.875rem; }
.table-toolbar-due { border: 1px solid var(--ob-border-strong); border-radius: 6px; background: var(--ob-surface); color: var(--ob-text); padding: 4px 6px; }
.table-scroll { min-height: 0; flex: 1; overflow: auto; }
.table-header { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; border-bottom: 1px solid var(--ob-border); background: var(--ob-surface); font-size: 0.75rem; font-weight: 600; color: var(--ob-text-muted); }
.table-header-cell { flex-shrink: 0; overflow: hidden; padding: 8px; text-overflow: ellipsis; white-space: nowrap; }
.table-sort { border: none; background: transparent; padding: 0; font: inherit; color: inherit; cursor: pointer; }
.table-sort:hover { color: var(--ob-text); }
.table-select-all, .table-select { position: relative; flex-shrink: 0; width: 28px; height: 28px; border: none; background: transparent; font-size: 0; color: transparent; cursor: pointer; }
.table-select-all::before, .table-select::before { content: ''; position: absolute; inset: 7px; border: 1px solid var(--ob-border-strong); border-radius: 4px; }
.table-select-all[aria-checked='true']::before, .table-select--on::before { border-color: var(--ob-primary); background: var(--ob-primary); }
.table-select-all[aria-checked='true']::after, .table-select--on::after { content: '\\2713'; position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 0.75rem; color: #ffffff; }
.table-row { display: flex; align-items: center; border-bottom: 1px solid var(--ob-border); font-size: 0.875rem; color: var(--ob-text); transition: background-color 100ms; }
.table-row:hover { background: var(--ob-surface-hover); }
.table-row--child { background: var(--ob-surface-hover); color: var(--ob-text-muted); font-size: 0.8125rem; }
.table-group { display: flex; align-items: center; gap: 8px; border-bottom: 1px solid var(--ob-border); background: var(--ob-surface-hover); padding: 6px 8px; font-size: 0.75rem; font-weight: 600; }
.table-group-context { margin: 0; letter-spacing: 0.025em; text-transform: uppercase; color: var(--ob-text); }
.table-group-duration, .table-group-count { color: var(--ob-text-muted); }
.table-cell-wrap { display: flex; flex-shrink: 0; align-items: center; overflow: hidden; padding: 6px 8px; }
.table-cell { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.table-cell-hidden { display: none; }
.table-edit { width: 100%; border: 1px solid var(--ob-primary); border-radius: 4px; background: var(--ob-surface); color: var(--ob-text); padding: 2px 4px; font-size: inherit; }
.cell-status { display: flex; align-items: center; gap: 2px; }
.table-complete { border: none; background: transparent; font-size: 1rem; color: var(--ob-text-muted); cursor: pointer; }
.table-complete:hover { color: var(--ob-primary); }
.table-complete--done { color: #22c55e; }
.table-complete--pending { opacity: 0.5; }
.table-copy { border: none; background: transparent; font-size: 0.875rem; color: var(--ob-text-muted); cursor: pointer; }
.table-copy:hover { color: var(--ob-primary); }
.cell-title-wrap { display: flex; min-width: 0; align-items: center; gap: 4px; overflow: hidden; }
.table-expand { width: 20px; border: none; background: transparent; color: var(--ob-text-muted); cursor: pointer; }
.table-expand-spacer { display: inline-block; width: 20px; }
.cell-active { font-variant-numeric: tabular-nums; color: var(--ob-text-muted); }
.table-active--running { color: var(--ob-accent); font-weight: 500; }
.table-scheduled-time { color: #d97706; font-size: 0.75rem; }
.table-actions-cell { display: flex; align-items: center; gap: 4px; }
.table-settings-button { margin-left: auto; border: none; background: transparent; color: var(--ob-text-muted); cursor: pointer; }
.table-settings-button:hover { color: var(--ob-text); }
.table-settings { padding: 4px; }
.table-settings-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.table-settings-item { display: flex; width: 100%; gap: 6px; border: none; background: transparent; border-radius: 6px; padding: 6px 8px; font-size: 0.875rem; text-align: left; color: var(--ob-text-muted); cursor: pointer; }
.table-settings-item:hover { background: var(--ob-surface-hover); }
.table-settings-on { color: var(--ob-text); font-weight: 500; }
.table-subtasks-popover, .table-tag-list, .table-subtask-list { margin: 0; padding: 8px; list-style: none; }
.table-subtask { font-size: 0.875rem; padding: 2px 0; }
.table-subtask--done { color: var(--ob-text-muted); text-decoration: line-through; }
.table-popover-note { padding: 8px; font-size: 0.875rem; color: var(--ob-text-muted); }
.table-delete-body { display: flex; flex-direction: column; gap: 12px; }
.table-delete-actions { display: flex; justify-content: flex-end; gap: 8px; }
.table-delete-actions button { border: 1px solid var(--ob-border-strong); border-radius: 6px; background: var(--ob-surface); color: var(--ob-text); padding: 6px 12px; font-size: 0.875rem; cursor: pointer; }
.table-delete-confirm { border-color: var(--ob-danger) !important; background: var(--ob-danger) !important; color: #ffffff !important; }
.table-pagination { display: flex; align-items: center; gap: 8px; border-top: 1px solid var(--ob-border); padding: 8px 16px; font-size: 0.875rem; color: var(--ob-text); }
.table-pagination-hidden { display: none; }
.table-page-prev, .table-page-next { border: 1px solid var(--ob-border-strong); border-radius: 6px; background: var(--ob-surface); color: var(--ob-text); padding: 4px 10px; cursor: pointer; }
.table-page-prev:hover, .table-page-next:hover { background: var(--ob-surface-hover); }
.table-page-size { border: 1px solid var(--ob-border-strong); border-radius: 6px; background: var(--ob-surface); color: var(--ob-text); padding: 4px; }
.table-error { padding: 8px 16px; font-size: 0.875rem; color: var(--ob-danger); }
`;

/** Complete stylesheet: palette, interaction rules, then per-surface blocks. */
export const obStyles: string = `${OB_PALETTE}${OB_INTERACTION}${OB_FILTER_BAR}${OB_BOARD}${OB_CARDS}${OB_TABLE}`;

/** Whether the stylesheet is currently present in the document head. */
export function hasObStyles(): boolean {
  return document.getElementById(OB_STYLE_ID) !== null;
}

/**
 * Injects the ob-* stylesheet into <head> once.
 * Calling it again is a no-op while the tag is present.
 */
export function ensureObStyles(): void {
  if (hasObStyles()) return;
  const style = document.createElement('style');
  style.id = OB_STYLE_ID;
  style.textContent = obStyles;
  document.head.append(style);
}
