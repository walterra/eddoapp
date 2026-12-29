/**
 * Playwright configuration for UI e2e tests.
 *
 * Runs against dev-mode servers (tsx + Vite), so no production build is
 * required locally. Playwright starts and reuses servers automatically:
 * when `pnpm dev` servers are already running they are reused, otherwise
 * dedicated servers are started on the standard dev ports (web-api 3000,
 * Vite 5173).
 *
 * Run through `pnpm test:e2e:ui`: scripts/run_ui_e2e_tests.ts starts the
 * CouchDB testcontainer and exports COUCHDB_URL for the web-api process.
 */
import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

const isCI = Boolean(process.env.CI);
const repoRoot = path.resolve(import.meta.dirname, '..');
const webApiPort = 3000;
const webClientPort = 5173;
const serverStartupTimeout = 120_000;

export default defineConfig({
  testDir: './ui',
  timeout: 30_000,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  outputDir: './.output',
  use: {
    baseURL: `http://localhost:${webApiPort}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @eddo/web-client dev',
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
        COUCHDB_DB_NAME: 'todos-e2e',
      },
    },
  ],
});
