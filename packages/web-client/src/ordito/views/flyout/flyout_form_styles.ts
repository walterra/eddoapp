/**
 * Stylesheet for the ordito flyout edit form.
 *
 * The kit's per-field dirty indicator marks seeded fields "edited" the
 * moment an edit form opens: createForm snapshots value versions at
 * construction, so setValues seeding dirties every populated field, and the
 * public API exposes no resnapshot (reset() restores undefined values, not
 * the seeded baseline). The React reference flyout shows no dirty markers,
 * so scoped rules suppress the kit's markers inside the flyout form; the
 * unsaved-changes guard uses the editor's value-baseline predicate instead
 * of the kit dirty flag.
 */

/** Id of the injected <style> element; the idempotency key. */
export const FLYOUT_FORM_STYLE_ID = 'ordito-flyout-form-styles';

/** Scoped suppressors for the kit's per-field dirty indicators. */
const FLYOUT_FORM_CSS = `
.oc-flyout-form .oc-field--dirty .oc-field__label::after { content: none; }
.oc-flyout-form .oc-field__dirty { display: none; }
`;

/** Whether the stylesheet is currently present in the document head. */
export function hasFlyoutFormStyles(): boolean {
  return document.getElementById(FLYOUT_FORM_STYLE_ID) !== null;
}

/**
 * Injects the flyout edit-form stylesheet into <head> once.
 * Calling it again is a no-op while the tag is present.
 */
export function ensureFlyoutFormStyles(): void {
  if (hasFlyoutFormStyles()) return;
  const style = document.createElement('style');
  style.id = FLYOUT_FORM_STYLE_ID;
  style.textContent = FLYOUT_FORM_CSS;
  document.head.append(style);
}
