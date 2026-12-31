/** Browser flags shared by UI tests and contact-sheet rendering. */
export const deterministicBrowserArgs = [
  '--disable-gpu',
  '--disable-partial-raster',
  '--disable-skia-runtime-opts',
  '--num-raster-threads=1',
  '--disable-lcd-text',
  '--disable-smooth-scrolling',
  '--font-render-hinting=none',
  '--force-color-profile=srgb',
  '--hide-scrollbars',
] as const;
