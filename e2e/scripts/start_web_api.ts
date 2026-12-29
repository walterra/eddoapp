/**
 * Spawns web-api in dev mode against the CouchDB testcontainer started by
 * e2e/global_setup.ts. Playwright runs this as a webServer entry and kills
 * it after the test run.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const containerUrlFile = path.join(repoRoot, '.testcontainer-url');

if (!existsSync(containerUrlFile)) {
  console.error(
    '[ui-e2e] Missing .testcontainer-url. Run tests via "pnpm test:e2e:ui" ' +
      'so global setup starts the CouchDB testcontainer first.',
  );
  process.exit(1);
}

interface ContainerConnectionInfo {
  url: string;
}

const connectionInfo = JSON.parse(
  readFileSync(containerUrlFile, 'utf-8'),
) as ContainerConnectionInfo;

const child = spawn('pnpm', ['--filter', '@eddo/web-api', 'dev'], {
  cwd: repoRoot,
  stdio: 'inherit',
  env: {
    ...process.env,
    COUCHDB_URL: connectionInfo.url,
    COUCHDB_DB_NAME: 'todos-e2e',
    E2E_RUN: 'true',
  },
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
