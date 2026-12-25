import type nano from 'nano';
import { createHash } from 'node:crypto';
import type { CreateTodoArgs } from './create-todo.js';
import type { GetUserDb, ToolContext } from './types.js';
import { resolveCapture, type UrlCapture } from './url_capture_store.js';

export interface ArchivedUrlCapture extends UrlCapture {
  _id: string;
  _rev?: string;
  version: 'url_capture_alpha1';
}

/** Hashes the original notes to prevent cleanup from replacing concurrent user edits. */
export function descriptionHash(description: string): string {
  return createHash('sha256').update(description).digest('hex');
}

/** Archives extraction independently of the expiring in-memory cache. */
export async function stageUrlCleanup(
  original: CreateTodoArgs,
  prepared: CreateTodoArgs,
  context: ToolContext,
  getUserDb: GetUserDb,
): Promise<CreateTodoArgs> {
  if (!prepared.urlCaptureRef || !context.session) return prepared;
  const capture = resolveCapture(context.session.dbName, prepared.urlCaptureRef);
  const db = getUserDb(context) as unknown as nano.DocumentScope<ArchivedUrlCapture>;
  const sourceId = `url_capture_${prepared.urlCaptureRef}`;
  try {
    await db.insert({ ...capture, _id: sourceId, version: 'url_capture_alpha1' });
  } catch (error) {
    if (!(error && typeof error === 'object' && 'statusCode' in error && error.statusCode === 409))
      throw error;
  }
  return {
    ...prepared,
    description: original.description,
    metadata: {
      ...prepared.metadata,
      'web:sourceCaptureId': sourceId,
      'web:cleanupStatus': 'pending',
      'web:cleanupBaseHash': descriptionHash(original.description),
    },
  };
}
