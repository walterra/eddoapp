/**
 * Global setup: starts a disposable CouchDB testcontainer before tests run.
 * Connection details land in .testcontainer-url at the repo root, which
 * start_web_api.ts reads when spawning web-api. The returned teardown
 * function stops the container after the test run.
 */
import { setupTestcontainer, teardownTestcontainer } from '../test/global-testcontainer-setup';

export default async function globalSetup(): Promise<() => Promise<void>> {
  await setupTestcontainer();
  return teardownTestcontainer;
}
