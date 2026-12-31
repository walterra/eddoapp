#!/usr/bin/env tsx
/**
 * Runs Playwright UI e2e tests with a disposable CouchDB testcontainer.
 *
 * Owns the CouchDB lifecycle: starts the container, exports its URL to the
 * Playwright process (which passes it to the web-api webServer), then tears
 * the container down after the run. CI visual capture and baseline comparison
 * run after Playwright, including when individual tests fail.
 */
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { isVisualRegressionEnabled, visualOutputDir } from '../e2e/visual/paths';
import {
  loadTestcontainerConfig,
  setupTestcontainer,
  teardownTestcontainer,
} from '../test/global-testcontainer-setup';

interface ContainerConnectionInfo {
  url: string;
}

function runProcess(command: string, args: string[]): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', env: { ...process.env } });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

function runPlaywright(): Promise<number> {
  return runProcess('pnpm', ['exec', 'playwright', 'test', '--config', 'e2e/playwright.config.ts']);
}

async function runVisualRegression(): Promise<number> {
  if (!isVisualRegressionEnabled()) return 0;
  const mode = process.env.E2E_VISUAL_BASELINE === 'update' ? 'update' : 'compare';
  return runProcess('pnpm', ['exec', 'tsx', 'e2e/visual/run.ts', '--mode', mode]);
}

async function runUiE2ETests(): Promise<void> {
  console.log('🐳 Starting CouchDB testcontainer for UI e2e tests...');
  await setupTestcontainer();

  const connectionInfo = loadTestcontainerConfig() as ContainerConnectionInfo | null;
  if (!connectionInfo) {
    throw new Error('Failed to load CouchDB testcontainer connection info');
  }
  process.env.COUCHDB_URL = connectionInfo.url;
  process.env.COUCHDB_DB_NAME = 'todos-e2e';

  if (isVisualRegressionEnabled()) {
    await rm(visualOutputDir, { recursive: true, force: true });
  }

  let testExitCode = 0;
  try {
    console.log('🧪 Running UI e2e tests...');
    testExitCode = await runPlaywright();
    if (isVisualRegressionEnabled()) {
      const visualExitCode = await runVisualRegression();
      if (visualExitCode !== 0 && testExitCode === 0) testExitCode = visualExitCode;
    }
  } finally {
    await teardownTestcontainer();
  }

  process.exit(testExitCode);
}

runUiE2ETests().catch((error: Error) => {
  console.error('❌ UI e2e test runner failed:', error);
  teardownTestcontainer().catch(() => undefined);
  process.exit(1);
});
