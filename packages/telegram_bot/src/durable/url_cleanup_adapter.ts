import type {
  UrlCleanupDependencies,
  UrlCleanupSource,
} from '@eddo/assistant-server/url_cleanup_types';
import { createProjectedParser } from '@eddo/core-shared/validation/projected_parser';
import { arr, nullable, obj, opt, str } from '@eddo/core-shared/validation/schema_parser';
import { authorizeToolPermission, type ToolBridgeOptions } from './tools.js';

const jobs = createProjectedParser(obj({ data: obj({ ids: arr(str({ minLength: 1 })) }) }));
const source = createProjectedParser(
  obj({
    data: nullable(
      obj({
        id: str(),
        sourceId: str(),
        sourceUrl: str(),
        title: str(),
        author: opt(str()),
        markdown: str({ maxLength: 1000000 }),
      }),
    ),
  }),
);

/** Reads bounded structured MCP results without putting the source into chat tool output. */
function structured(result: unknown): unknown {
  if (typeof result === 'string') return JSON.parse(result);
  if (!result || typeof result !== 'object' || Array.isArray(result))
    throw new Error('Invalid cleanup response');
  if ('isError' in result && result.isError === true)
    throw new Error('URL cleanup MCP operation failed');
  return 'structuredContent' in result ? result.structuredContent : result;
}

/** Binds the background worker to current account credentials, not a persisted API key. */
export function createUrlCleanupAdapter(
  options: ToolBridgeOptions,
): UrlCleanupDependencies | undefined {
  if (!options.client.tools.some((tool) => tool.name === 'listUrlCleanupJobs')) return undefined;
  const user = () => authorizeToolPermission(options, { allowed: true, callNumber: 0 });
  const invoke = async (name: string, args: Record<string, unknown>): Promise<unknown> =>
    structured(await options.client.invoke(name, args, await user()));
  return {
    authorize: user,
    next: async () => jobs.parse(await invoke('listUrlCleanupJobs', {})).data.ids[0],
    load: async (id): Promise<UrlCleanupSource | null> => {
      const result = source.parse(await invoke('readUrlCleanupSource', { id })).data;
      if (result && result.id !== id) throw new Error('URL cleanup identity mismatch');
      return result;
    },
    complete: async (result) => {
      await invoke('completeUrlCleanup', { ...result });
    },
  };
}
