/**
 * Dark-mode theming for the ordito auth screens' kit controls.
 *
 * The ui-components kit themes oc-* classes exclusively through the --oc-*
 * custom properties and ships no dark palette, so under the app's .dark
 * class the kit variables flip on the auth card: field labels and inputs
 * pick up dark colors (flowbite parity with the React auth screens).
 */

/** Id of the injected <style> element; the idempotency key. */
export const AUTH_STYLE_ID = 'ordito-auth-styles';

/** Dark palette overrides scoped to the auth card (flowbite dark grays). */
const AUTH_DARK_VARS = `
.dark .oc-auth-card {
  --oc-color-bg: #374151;
  --oc-color-surface: #1f2937;
  --oc-color-text: #f9fafb;
  --oc-color-text-muted: #9ca3af;
  --oc-color-border: #4b5563;
}
`;

/** Whether the stylesheet is currently present in the document head. */
export function hasAuthStyles(): boolean {
  return document.getElementById(AUTH_STYLE_ID) !== null;
}

/** Injects the auth dark palette once (idempotent by style id). */
export function ensureAuthStyles(): void {
  if (hasAuthStyles()) return;
  const style = document.createElement('style');
  style.id = AUTH_STYLE_ID;
  style.textContent = AUTH_DARK_VARS;
  document.head.append(style);
}
