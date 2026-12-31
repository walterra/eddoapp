/**
 * Static header icons as ordito template results.
 *
 * The React header used react-icons/hi (Heroicons v1 outline) components;
 * the shell embeds the same SVG markup directly. ordito templates carry no
 * SVG namespace awareness, so each icon parses its markup through a
 * <template> element and hands the parsed node back as a nested
 * TemplateResult fragment.
 */

import type { TemplateResult } from '@orditojs/core';

/** Heroicons v1 outline path data the React header rendered. */
const ICON_PATHS = {
  chat: 'M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z',
  clipboard:
    'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01',
  close: 'M6 18L18 6M6 6l12 12',
  logout:
    'M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1',
  search: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z',
  sparkles:
    'M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z',
  user: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
} as const;

/** The icon names the shell renders. */
export type IconName = keyof typeof ICON_PATHS;

/**
 * Builds an icon as a nested TemplateResult.
 *
 * @param name icon to render
 * @param className tailwind sizing classes (default h-5 w-5)
 * @return template result whose fragment carries the parsed <svg>
 */
export function iconTemplate(name: IconName, className = 'h-5 w-5'): TemplateResult {
  const template = document.createElement('template');
  template.innerHTML =
    `<svg stroke="currentColor" fill="none" stroke-width="2" viewBox="0 0 24 24" ` +
    `aria-hidden="true" class="${className}" height="1em" width="1em" ` +
    `xmlns="http://www.w3.org/2000/svg">` +
    `<path stroke-linecap="round" stroke-linejoin="round" d="${ICON_PATHS[name]}"></path></svg>`;
  const first = template.content.firstElementChild;
  if (first === null) throw new Error(`app-shell: icon "${name}" failed to parse`);
  const fragment = document.createDocumentFragment();
  fragment.append(first);
  return { fragment, dispose: (): void => undefined };
}
