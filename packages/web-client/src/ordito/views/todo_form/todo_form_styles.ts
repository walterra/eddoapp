/**
 * Stylesheet for the add-todo popover and its form.
 *
 * The kit's `oc-popover` ships no width and the kit ships no chip styling
 * for the tags field, so both live here: the popover gets the React
 * reference's 320px compact width (`w-80 p-3`), the form a vertical flex
 * layout, and the tags field its chips and suggestion list. Injected once,
 * keyed by element id (the ob_styles.ts / style_injection.ts pattern).
 * Colors resolve through the kit's `--oc-*` variables with `--ob-*`
 * fallbacks, so the sheet works with or without the view palette and in
 * both themes.
 */

/** Id of the injected <style> element; the idempotency key. */
export const TODO_FORM_STYLE_ID = 'ordito-todo-form-styles';

const TODO_FORM_CSS = `
.oc-todo-popover { box-sizing: border-box; width: 320px; max-width: calc(100vw - 16px); padding: 12px; }
.oc-todo-form { display: flex; flex-direction: column; gap: 8px; font-size: 0.875rem; }
.oc-todo-form__header { display: flex; align-items: center; justify-content: space-between; font-weight: 500; color: var(--ob-text, #171717); }
.oc-todo-form__toggle { border: none; background: none; padding: 0; font-size: 0.75rem; color: var(--ob-text-muted, #737373); cursor: pointer; transition: color 150ms; }
.oc-todo-form__toggle:hover { color: var(--ob-text, #171717); }
.oc-todo-form__toggle:focus-visible { outline: 2px solid var(--oc-color-focus); outline-offset: 2px; }
.oc-todo-form .oc-field { gap: 2px; margin-bottom: 0; }
.oc-todo-form .oc-field__label { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.oc-todo-form .oc-field--dirty .oc-field__label::after { content: none; }
.oc-todo-form .oc-field__dirty { display: none; }
.oc-todo-form .oc-field__error { min-height: 0; }
.oc-todo-form .oc-field__input { box-sizing: border-box; width: 100%; padding: 6px 10px; font-size: 0.875rem; }
.oc-todo-form__row { display: flex; gap: 8px; }
.oc-todo-form__context { flex: 1; }
.oc-todo-form__due { flex: none; width: 112px; }
.oc-todo-form__advanced { display: flex; flex-direction: column; gap: 8px; }
.oc-todo-form__error { margin: 0; font-size: 0.75rem; color: var(--oc-color-danger); }
.oc-todo-form__error:empty { display: none; }
.oc-todo-form__actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.oc-todo-form .oc-btn { padding: 4px 14px; font-size: 0.75rem; }
.oc-tag-row { display: flex; flex-wrap: wrap; gap: 4px; }
.oc-tag-row:empty { display: none; }
.oc-tag { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border: 1px solid var(--oc-color-border); border-radius: var(--oc-radius-full); background: var(--oc-color-surface); font-size: 0.75rem; color: var(--ob-text, #171717); }
.oc-tag .oc-tag__remove { padding: 0 2px; border: none; background: none; font-size: 0.875rem; line-height: 1; color: var(--ob-text-muted, #737373); }
.oc-tag .oc-tag__remove:hover { color: var(--ob-text, #171717); background: none; }
.oc-tag-suggestions { display: flex; flex-direction: column; max-height: 128px; overflow-y: auto; border: 1px solid var(--oc-color-border); border-radius: var(--oc-radius-sm); background: var(--oc-color-bg); }
.oc-tag-suggestions[hidden] { display: none; }
.oc-tag-suggestion { border: none; background: none; padding: 4px 8px; font-size: 0.75rem; text-align: left; color: var(--ob-text, #171717); cursor: pointer; }
.oc-tag-suggestion--selected { background: var(--oc-color-surface); }
`;

/** Whether the stylesheet is currently present in the document head. */
export function hasTodoFormStyles(): boolean {
  return document.getElementById(TODO_FORM_STYLE_ID) !== null;
}

/**
 * Injects the add-todo stylesheet into <head> once.
 * Calling it again is a no-op while the tag is present.
 */
export function ensureTodoFormStyles(): void {
  if (hasTodoFormStyles()) return;
  const style = document.createElement('style');
  style.id = TODO_FORM_STYLE_ID;
  style.textContent = TODO_FORM_CSS;
  document.head.append(style);
}
