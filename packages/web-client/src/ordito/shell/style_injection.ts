/**
 * Idempotent injection of the @orditojs/ui-components stylesheet.
 *
 * Ordito views render `oc-*` classes whose styles ship as a string export
 * (`uiStyles`). Hosts that prefer a single bundled entry inject the CSS from
 * JS instead of linking `@orditojs/ui-components/styles.css`. Injection is
 * keyed by element id, so repeated calls never duplicate the tag.
 */

import { uiStyles } from '@orditojs/ui-components';

/** Id of the injected <style> element; the idempotency key. */
export const UI_STYLE_ID = 'ordito-ui-styles';

/**
 * Eddo forms surface validation errors without ordito's dirty-state labels.
 * Keep the error channel untouched; only suppress the visual dirty markers.
 * See walterra/ordito#164 for the upstream opt-out request.
 */
const FORM_ERROR_ONLY_CSS = `
.oc-field__dirty { display: none; }
.oc-field--dirty .oc-field__label::after { content: none; }
`;

/** Whether the stylesheet is currently present in the document head. */
export function hasUiStyles(): boolean {
  return document.getElementById(UI_STYLE_ID) !== null;
}

/**
 * Injects the ui-components stylesheet into <head> once.
 * Calling it again is a no-op while the tag is present.
 */
export function injectUiStyles(): void {
  if (hasUiStyles()) return;
  const style = document.createElement('style');
  style.id = UI_STYLE_ID;
  style.textContent = `${uiStyles}\n${FORM_ERROR_ONLY_CSS}`;
  document.head.append(style);
}
