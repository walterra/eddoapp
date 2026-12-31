/**
 * Playwright configuration for UI e2e tests.
 *
 * Runs against dev-mode servers (tsx + Vite), so no production build of the
 * UI is required locally. Playwright starts and reuses servers automatically:
 * when servers are already running on the configured ports they are reused,
 * otherwise dedicated servers are started.
 *
 * Ports come from E2E_API_PORT (default 3000) and E2E_VITE_PORT (default
 * 5173) so parallel runs can use isolated port pairs. See e2e/README.md for
 * running the suite against a persistent stack.
 *
 * The full lifecycle (CouchDB testcontainer + servers) is managed by
 * `pnpm test:e2e:ui`, which exports COUCHDB_URL for the web-api process.
 */
import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { deterministicBrowserArgs } from './visual/browser';

const isCI = Boolean(process.env.CI);
const repoRoot = path.resolve(import.meta.dirname, '..');
const webApiPort = Number(process.env.E2E_API_PORT ?? 3000);
const webClientPort = Number(process.env.E2E_VITE_PORT ?? 5173);
const serverStartupTimeout = 120_000;

export default defineConfig({
  testDir: './ui',
  timeout: 60_000,
  retries: isCI ? 1 : 0,
  reporter: isCI
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : [['list']],
  outputDir: process.env.E2E_OUTPUT_DIR ?? './.output',
  use: {
    baseURL: `http://localhost:${webApiPort}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
        colorScheme: 'light',
        reducedMotion: 'reduce',
        locale: 'en-US',
        timezoneId: 'UTC',
        launchOptions: { args: [...deterministicBrowserArgs] },
      },
    },
  ],
  webServer: [
    {
      command: `pnpm --filter @eddo/web-client exec vite --port ${webClientPort} --strictPort`,
      cwd: repoRoot,
      url: `http://localhost:${webClientPort}`,
      reuseExistingServer: !isCI,
      timeout: serverStartupTimeout,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: 'pnpm --filter @eddo/web-api dev',
      cwd: repoRoot,
      url: `http://localhost:${webApiPort}/health`,
      reuseExistingServer: !isCI,
      timeout: serverStartupTimeout,
      stdout: 'ignore',
      stderr: 'pipe',
      env: {
        PORT: String(webApiPort),
        VITE_DEV_SERVER_URL: `http://localhost:${webClientPort}`,
        COUCHDB_DB_NAME: 'todos-e2e',
      },
    },
  ],
});
