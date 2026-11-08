import type { ToolRegistry } from '../tool_registry.js';
import { executeFetchUrl, fetchUrlDescription, fetchUrlParameters } from './fetch_url.js';
import { wrapToolExecution } from './tool-wrapper.js';
import type { GetUserDb } from './types.js';
import {
  cleanupJobParameters,
  cleanupListParameters,
  cleanupResultParameters,
  completeUrlCleanup,
  listUrlCleanupJobs,
  readUrlCleanupSource,
} from './url_cleanup_tools.js';

/** Registers public-page extraction without granting browser or filesystem access. */
export function registerUrlTools(server: ToolRegistry, getUserDb: GetUserDb): void {
  server.addTool({
    name: 'fetchUrl',
    description: fetchUrlDescription,
    parameters: fetchUrlParameters,
    execute: wrapToolExecution('fetchUrl', executeFetchUrl),
  });
  server.addTool({
    name: 'listUrlCleanupJobs',
    description: 'Lists pending URL cleanup IDs for the background worker.',
    parameters: cleanupListParameters,
    execute: wrapToolExecution('listUrlCleanupJobs', (_args, context) =>
      listUrlCleanupJobs(context, getUserDb),
    ),
  });
  server.addTool({
    name: 'readUrlCleanupSource',
    description: 'Reads archived untrusted page Markdown for a pending cleanup job.',
    parameters: cleanupJobParameters,
    execute: wrapToolExecution('readUrlCleanupSource', (args, context) =>
      readUrlCleanupSource(args.id, context, getUserDb),
    ),
  });
  server.addTool({
    name: 'completeUrlCleanup',
    description:
      'Applies background cleanup without overwriting concurrent description edits. Omit markdown to mark failure.',
    parameters: cleanupResultParameters,
    execute: wrapToolExecution('completeUrlCleanup', (args, context) =>
      completeUrlCleanup(args, context, getUserDb),
    ),
  });
}
