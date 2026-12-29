#!/usr/bin/env tsx
/**
 * Runs Playwright UI e2e tests with a disposable CouchDB testcontainer.
 *
 * Owns the CouchDB lifecycle: starts the container, exports its URL to the
 * Playwright process (which passes it to the web-api webServer), then tears
 * the container down after the run.
 */
import { spawn } from 'node:child_process';
import {
  loadTestcontainerConfig,
  setupTestcontainer,
  teardownTestcontainer,
} from '../test/global-testcontainer-setup';

interface ContainerConnectionInfo {
  url: string;
}

function runPlaywright(): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'pnpm',
      ['exec', 'playwright', 'test', '--config', 'e2e/playwright.config.ts'],
      { stdio: 'inherit', env: { ...process.env } },
    );
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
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

  let testExitCode = 0;
  try {
    console.log('🧪 Running UI e2e tests...');
    testExitCode = await runPlaywright();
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
