import type { CreateTodoArgs } from './create-todo.js';
import { readUrl } from './jina_reader.js';
import type { ToolContext } from './types.js';
import { enrichTodoArgs } from './url_capture_enrichment.js';
import { cachedCapture, storeCapture } from './url_capture_store.js';

/** Enriches empty read-later link saves even when callers omit the capture workflow. */
export async function prepareUrlSave(
  args: CreateTodoArgs,
  context: ToolContext,
): Promise<CreateTodoArgs> {
  if (args.urlCaptureRef) return enrichTodoArgs(args, context);
  const owner = context.session?.dbName;
  if (!owner || args.context !== 'read-later' || !args.link || args.description.trim()) return args;
  try {
    const reference =
      cachedCapture(owner, args.link) ?? storeCapture(owner, await readUrl(args.link));
    return enrichTodoArgs({ ...args, urlCaptureRef: reference }, context);
  } catch {
    context.log.warn(
      'URL capture unavailable; preserving read-later link without extracted content',
    );
    return {
      ...args,
      metadata: { ...args.metadata, 'web:captureStatus': 'unavailable' },
    };
  }
}
