import type { DocumentScope } from 'nano';
import { randomUUID } from 'node:crypto';

import { YoutubeImportError } from './import_types';

export interface YoutubeImportLockDocument {
  _id: string;
  _rev?: string;
  token: string;
  expiresAt: number;
}
export interface YoutubeImportLock {
  assertOwned(): Promise<void>;
  release(): Promise<void>;
}
const LOCK_ID = '_local/youtube-history-import-lock';

/** Reads an optional lock without treating storage failures as absence. */
async function currentLock(
  db: DocumentScope<YoutubeImportLockDocument>,
): Promise<YoutubeImportLockDocument | undefined> {
  try {
    return await db.get(LOCK_ID);
  } catch (error) {
    if (error && typeof error === 'object' && 'statusCode' in error && error.statusCode === 404)
      return undefined;
    throw error;
  }
}

/** Serializes manual imports for one account and fails closed if ownership expires. */
export async function acquireYoutubeImportLock(
  db: DocumentScope<YoutubeImportLockDocument>,
): Promise<YoutubeImportLock> {
  const previous = await currentLock(db);
  if (previous && previous.expiresAt > Date.now())
    throw new YoutubeImportError('Another YouTube import holds this account lock');
  const token = randomUUID();
  await db.insert({ _id: LOCK_ID, _rev: previous?._rev, token, expiresAt: Date.now() + 3_600_000 });
  return {
    async assertOwned() {
      const current = await currentLock(db);
      if (current?.token !== token || current.expiresAt <= Date.now())
        throw new YoutubeImportError('YouTube import lock expired or changed');
    },
    async release() {
      const current = await currentLock(db);
      if (current?.token === token && current._rev) await db.destroy(LOCK_ID, current._rev);
    },
  };
}
