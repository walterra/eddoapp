import { chromium } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { deterministicBrowserArgs } from './browser';
import { visualOutputDir } from './paths';
import type { VisualManifest, VisualTestRun } from './types';

interface SheetLayout {
  width: number;
  height: number;
  columns: number;
  tileWidth: number;
  tileHeight: number;
}

const MARGIN = 16;
const GAP = 16;
const LABEL_HEIGHT = 30;
const HEADER_HEIGHT = 52;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function layoutFor(dimensions: { width: number; height: number }[]): SheetLayout {
  const columns = dimensions.length > 1 ? 2 : 1;
  const tileWidth = Math.max(...dimensions.map((dimension) => dimension.width));
  const tileHeight = Math.max(...dimensions.map((dimension) => dimension.height));
  const rows = Math.ceil(dimensions.length / columns);
  return {
    columns,
    tileWidth,
    tileHeight,
    width: MARGIN * 2 + columns * tileWidth + (columns - 1) * GAP,
    height:
      MARGIN * 2 +
      HEADER_HEIGHT +
      GAP +
      rows * (LABEL_HEIGHT + tileHeight) +
      Math.max(0, rows - 1) * GAP,
  };
}

async function readScreens(
  run: VisualTestRun,
): Promise<
  { screen: VisualTestRun['screens'][number]; buffer: Buffer; width: number; height: number }[]
> {
  return Promise.all(
    run.screens.map(async (screen) => {
      const buffer = await readFile(path.join(visualOutputDir, screen.path));
      const image = PNG.sync.read(buffer);
      return { screen, buffer, width: image.width, height: image.height };
    }),
  );
}

function contactSheetHtml(
  run: VisualTestRun,
  screens: {
    screen: VisualTestRun['screens'][number];
    buffer: Buffer;
    width: number;
    height: number;
  }[],
  layout: SheetLayout,
): string {
  const tiles = screens
    .map((screen, index) => {
      const image = `data:image/png;base64,${screen.buffer.toString('base64')}`;
      return `<section style="width:${layout.tileWidth}px">
        <div style="height:${LABEL_HEIGHT}px;box-sizing:border-box;padding:7px 4px;color:#374151;font:14px Arial,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${index + 1}. ${escapeHtml(screen.screen.name)}</div>
        <div style="width:${layout.tileWidth}px;height:${layout.tileHeight}px;display:flex;align-items:center;justify-content:center;background:#fff;border:1px solid #d1d5db;box-sizing:border-box">
          <img src="${image}" width="${screen.width}" height="${screen.height}" style="display:block;max-width:none;max-height:none">
        </div>
      </section>`;
    })
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #f3f4f6; scrollbar-width: none; }
    html::-webkit-scrollbar, body::-webkit-scrollbar { display: none; }
    body { font-family: Arial, sans-serif; overflow-x: hidden; }
    main { padding: ${MARGIN}px; width: ${layout.width}px; }
    h1 { height: ${HEADER_HEIGHT}px; margin: 0 0 ${GAP}px; color: #111827; font: 600 20px Arial, sans-serif; overflow: hidden; }
    .grid { display: grid; grid-template-columns: repeat(${layout.columns}, ${layout.tileWidth}px); gap: ${GAP}px; }
  </style></head><body><main><h1>${escapeHtml(run.file)} — ${escapeHtml(run.title)}</h1><div class="grid">${tiles}</div></main></body></html>`;
}

async function waitForImages(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(async () => {
    await Promise.all(
      Array.from(document.images).map(
        (image) =>
          new Promise<void>((resolve) => {
            if (image.complete) {
              resolve();
              return;
            }
            image.addEventListener('load', () => resolve(), { once: true });
            image.addEventListener('error', () => resolve(), { once: true });
          }),
      ),
    );
    await document.fonts.ready;
  });
}

/** Composes one lossless contact sheet per test using the installed browser. */
export async function generateContactSheets(manifest: VisualManifest): Promise<void> {
  const runs = manifest.tests.filter((run) => run.screens.length > 0);
  if (runs.length === 0) return;

  const browser = await chromium.launch({
    headless: true,
    args: [...deterministicBrowserArgs],
  });
  try {
    for (const run of runs) {
      const screens = await readScreens(run);
      const layout = layoutFor(screens);
      const html = contactSheetHtml(run, screens, layout);
      const context = await browser.newContext({
        viewport: { width: layout.width, height: 720 },
        deviceScaleFactor: 1,
        locale: 'en-US',
        timezoneId: 'UTC',
      });
      const page = await context.newPage();
      try {
        await page.setContent(html, { waitUntil: 'load' });
        await waitForImages(page);
        const output = path.join(visualOutputDir, 'sheets', `${run.testId}.png`);
        await mkdir(path.dirname(output), { recursive: true });
        await page.screenshot({
          path: output,
          fullPage: true,
          animations: 'disabled',
          caret: 'hide',
        });
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
