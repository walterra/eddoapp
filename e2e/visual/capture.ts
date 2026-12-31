import type { Page, TestInfo } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { makeTestId, relativeToVisualOutput, repoRoot, slugify, visualOutputDir } from './paths';
import type { VisualScreen, VisualTestRun } from './types';

const sessions = new WeakMap<Page, VisualCaptureSession>();

const CAPTURE_STYLE = '*, *::before, *::after { transition: none !important; }';

/**
 * Captures deterministic viewport screenshots and records them per test.
 * Navigation and reload screens are automatic; tests can add named screens
 * with captureScreen().
 */
export class VisualCaptureSession {
  private readonly page: Page;
  private readonly testInfo: TestInfo;
  private readonly testId: string;
  private readonly title: string;
  private readonly screens: VisualScreen[] = [];
  private navigationCount = 0;
  private originalGoto: Page['goto'];
  private originalReload: Page['reload'];

  constructor(page: Page, testInfo: TestInfo) {
    this.page = page;
    this.testInfo = testInfo;
    this.title = testInfo.titlePath.slice(1).join(' > ') || testInfo.title;
    this.testId = makeTestId(testInfo.file, this.title, testInfo.project.name);
    this.originalGoto = page.goto.bind(page);
    this.originalReload = page.reload.bind(page);
  }

  async start(): Promise<void> {
    sessions.set(this.page, this);
    this.page.goto = (async (...args: Parameters<Page['goto']>) => {
      const response = await this.originalGoto(...args);
      this.navigationCount += 1;
      await this.capture(`navigation-${this.navigationCount}`);
      return response;
    }) as Page['goto'];
    this.page.reload = (async (...args: Parameters<Page['reload']>) => {
      const response = await this.originalReload(...args);
      this.navigationCount += 1;
      await this.capture(`reload-${this.navigationCount}`);
      return response;
    }) as Page['reload'];
  }

  async capture(name: string): Promise<void> {
    if (this.page.isClosed() || this.page.url() === 'about:blank') return;

    await this.page.mouse.move(8, 8);
    await this.settle();
    const buffer = await this.screenshot();
    const safeName = slugify(name) || 'screen';
    const fileName = `${safeName}-${this.screens.length + 1}.png`;
    const directory = path.join(
      visualOutputDir,
      'screens',
      this.testId,
      `retry-${this.testInfo.retry}`,
    );
    await mkdir(directory, { recursive: true });
    const filePath = path.join(directory, fileName);
    await writeFile(filePath, buffer);
    this.screens.push({ name: safeName, path: relativeToVisualOutput(filePath) });
  }

  async finish(): Promise<void> {
    let captureError: string | undefined;
    try {
      await this.capture('final');
    } catch (error) {
      captureError = error instanceof Error ? error.message : String(error);
    }

    this.page.goto = this.originalGoto;
    this.page.reload = this.originalReload;
    sessions.delete(this.page);

    const run: VisualTestRun = {
      testId: this.testId,
      file: path.relative(repoRoot, path.resolve(this.testInfo.file)).split(path.sep).join('/'),
      title: this.title,
      project: this.testInfo.project.name,
      retry: this.testInfo.retry,
      status: this.testInfo.errors.length > 0 ? 'failed' : (this.testInfo.status ?? 'failed'),
      screens: this.screens,
      ...(captureError ? { captureError } : {}),
    };
    const directory = path.join(visualOutputDir, 'runs');
    await mkdir(directory, { recursive: true });
    await writeFile(
      path.join(directory, `${this.testId}-retry-${this.testInfo.retry}.json`),
      JSON.stringify(run, null, 2),
    );
  }

  private async settle(): Promise<void> {
    await this.page.waitForLoadState('domcontentloaded').catch(() => undefined);
    // React may mount the loading view after DOMContentLoaded.
    await this.page.waitForTimeout(100);
    await this.page
      .waitForFunction(() => !document.body?.innerText.includes('Loading view...'), undefined, {
        timeout: 10_000,
      })
      .catch(() => undefined);
    await this.page
      .evaluate(async () => {
        await document.fonts.ready;
      })
      .catch(() => undefined);
    await this.waitForStableScroll();
    // Let lazy React views and CSS transitions reach a stable frame.
    await this.page.waitForTimeout(250);
  }

  private async waitForStableScroll(): Promise<void> {
    await this.page.evaluate(async () => {
      await new Promise<void>((resolve) => {
        let previous = window.scrollY;
        let stableFrames = 0;
        const check = (): void => {
          if (window.scrollY === previous) {
            stableFrames += 1;
          } else {
            previous = window.scrollY;
            stableFrames = 0;
          }
          if (stableFrames >= 5) {
            resolve();
            return;
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      });
    });
  }

  private async screenshot(): Promise<Buffer> {
    // Color transitions can finish at different rasterization states even after
    // Playwright disables animations. Freeze them for the whole stability check.
    const style = await this.page.addStyleTag({ content: CAPTURE_STYLE });
    try {
      await this.page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
      let previous = await this.screenshotOnce();
      console.log(
        `VISUAL_FRAME ${this.title} ${createHash('sha256').update(previous).digest('hex').slice(0, 12)}`,
      );
      // A short stability check avoids capturing lazy loading or animations.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        await this.page.waitForTimeout(150);
        const current = await this.screenshotOnce();
        console.log(
          `VISUAL_FRAME ${this.title} ${createHash('sha256').update(current).digest('hex').slice(0, 12)} equal=${current.equals(previous)}`,
        );
        if (current.equals(previous)) return current;
        previous = current;
      }
      return previous;
    } finally {
      await style.evaluate((element) => element.remove()).catch(() => undefined);
    }
  }

  private async screenshotOnce(): Promise<Buffer> {
    const mask = [
      this.page.locator(
        '[data-visual-ignore], [data-counter], input#username, input#email, input#password, input#confirmPassword, input#telegramId, input#parentId, .react-flow, .animate-pulse, input[type="date"], input[type="time"]',
      ),
    ];
    const options = {
      animations: 'disabled' as const,
      caret: 'hide' as const,
      fullPage: false,
      mask,
      type: 'png' as const,
    };
    return this.withDynamicTextMasks(() => this.page.screenshot(options));
  }

  /** Normalizes run-varying text with fixed-width wrappers restored after capture. */
  private async withDynamicTextMasks<T>(callback: () => Promise<T>): Promise<T> {
    const pattern = [
      String.raw`\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?`,
      String.raw`\d{4}-\d{2}-\d{2}`,
      String.raw`\d{1,2}\/\d{1,2}\/\d{4}`,
      String.raw`[A-Z][a-z]{2} \d{1,2}(?:[/-]\d{1,2}(?:[/-]\d{4})?)?(?:, \d{4})?`,
      String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?`,
      String.raw`^CW\d+$`,
      String.raw`^(?:\d+[hdm]\s*)+$`,
    ].join('|');
    await this.page.evaluate((source) => {
      const state = window as unknown as {
        __eddoVisualMasks?: { container: HTMLSpanElement; original: Text }[];
      };
      state.__eddoVisualMasks?.forEach(({ container, original }) => {
        if (container.parentNode) container.replaceWith(original);
      });
      state.__eddoVisualMasks = [];
      if (!document.body) return;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const textNodes: Text[] = [];
      while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
      const expression = new RegExp(source, 'g');
      for (const node of textNodes) {
        const text = node.data;
        expression.lastIndex = 0;
        const matches = Array.from(text.matchAll(expression));
        if (matches.length === 0) continue;
        const parent = node.parentElement;
        if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName)) continue;
        if (parent.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rectangle = range.getBoundingClientRect();
        if (rectangle.width === 0 || rectangle.height === 0) continue;
        const container = document.createElement('span');
        container.setAttribute('data-visual-dynamic-mask', 'true');
        let cursor = 0;
        for (const match of matches) {
          const index = match.index ?? 0;
          if (index > cursor)
            container.appendChild(document.createTextNode(text.slice(cursor, index)));
          const value = match[0];
          const width = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)
            ? 240
            : /\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}|[A-Z][a-z]{2} \d{1,2}/.test(value)
              ? 180
              : /\d{1,2}:\d{2}/.test(value)
                ? 100
                : /^CW\d+$/.test(value)
                  ? 70
                  : 80;
          const mask = document.createElement('span');
          mask.style.cssText = `display:inline-block;box-sizing:border-box;width:${width}px;max-width:${width}px;overflow:hidden;white-space:nowrap;background:#ff00ff;color:transparent;line-height:inherit`;
          mask.textContent = value;
          container.appendChild(mask);
          cursor = index + value.length;
        }
        if (cursor < text.length)
          container.appendChild(document.createTextNode(text.slice(cursor)));
        node.replaceWith(container);
        state.__eddoVisualMasks.push({ container, original: node });
      }
    }, pattern);
    try {
      if (
        this.title.includes('completes and uncompletes') ||
        this.title.includes('creates a todo through')
      ) {
        const state = await this.page.evaluate(() => ({
          active: document.activeElement?.outerHTML.slice(0, 700),
          hover: Array.from(document.querySelectorAll(':hover')).map(
            (element) => `${element.tagName}.${element.className}`,
          ),
          scrollY: window.scrollY,
          masks: Array.from(document.querySelectorAll('[data-visual-dynamic-mask]')).map(
            (element) => {
              const rectangle = element.getBoundingClientRect();
              return {
                text: element.textContent,
                x: rectangle.x,
                y: rectangle.y,
                width: rectangle.width,
                height: rectangle.height,
              };
            },
          ),
          buttons: Array.from(document.querySelectorAll('button')).map((element) => {
            const rectangle = element.getBoundingClientRect();
            return {
              text: element.textContent,
              title: element.getAttribute('title'),
              x: rectangle.x,
              y: rectangle.y,
              width: rectangle.width,
              height: rectangle.height,
            };
          }),
        }));
        console.log(`VISUAL_DEBUG ${this.title} ${JSON.stringify(state)}`);
      }
      return await callback();
    } finally {
      await this.page
        .evaluate(() => {
          const state = window as unknown as {
            __eddoVisualMasks?: { container: HTMLSpanElement; original: Text }[];
          };
          state.__eddoVisualMasks?.forEach(({ container, original }) => {
            if (container.parentNode) container.replaceWith(original);
          });
          state.__eddoVisualMasks = [];
        })
        .catch(() => undefined);
    }
  }
}

/** Adds a named screen to the current test's contact sheet. No-op locally. */
export async function captureScreen(page: Page, name: string): Promise<void> {
  const session = sessions.get(page);
  if (!session) return;
  await session.capture(name);
}
