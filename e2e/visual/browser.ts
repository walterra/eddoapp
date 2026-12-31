/** Browser flags shared by UI tests and contact-sheet rendering. */
export const deterministicBrowserArgs = [
  '--disable-gpu',
  '--disable-lcd-text',
  '--disable-smooth-scrolling',
  '--font-render-hinting=none',
  '--force-color-profile=srgb',
] as const;
