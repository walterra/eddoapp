import type { APIRequestContext, Page, TestInfo } from '@playwright/test';
import { test as base, expect } from '@playwright/test';
import { VisualCaptureSession } from '../visual/capture';
import { isVisualRegressionEnabled } from '../visual/paths';

export { captureScreen } from '../visual/capture';
export { expect };
export type { APIRequestContext, Page, TestInfo };

/**
 * Extends Playwright's test with automatic CI-only visual capture. All UI
 * specs import test/expect from this module; local runs have no capture cost.
 */
export const test = base.extend<{ visualCapture: void }>({
  visualCapture: [
    async ({ page }, use, testInfo: TestInfo) => {
      if (!isVisualRegressionEnabled()) {
        await use();
        return;
      }

      const session = new VisualCaptureSession(page, testInfo);
      await session.start();
      try {
        await use();
      } finally {
        await session.finish();
      }
    },
    { auto: true },
  ],
});
