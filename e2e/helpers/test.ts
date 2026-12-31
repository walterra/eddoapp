import type { APIRequestContext, Page, TestInfo } from '@playwright/test';
import { test as base, expect } from '@playwright/test';
import { VisualCaptureSession } from '../visual/capture';
import { isVisualRegressionEnabled } from '../visual/paths';
import { FIXED_NOW_ISO } from './test_data';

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
      // Fix Date without pausing timers; Node fixtures use the same instant.
      await page.clock.setFixedTime(FIXED_NOW_ISO);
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
