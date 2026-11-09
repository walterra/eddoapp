import type { DocumentScope } from 'nano';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { acquireYoutubeImportLock, type YoutubeImportLockDocument } from './import_lock';

function fixture() {
  let document: YoutubeImportLockDocument | undefined;
  const get = vi.fn(async () => {
    if (!document) throw { statusCode: 404 };
    return { ...document };
  });
  const insert = vi.fn(async (value: YoutubeImportLockDocument) => {
    document = { ...value, _rev: '0-1' };
    return { ok: true };
  });
  const destroy = vi.fn(async () => {
    document = undefined;
  });
  const db = { get, insert, destroy } as unknown as DocumentScope<YoutubeImportLockDocument>;
  return {
    db,
    get,
    insert,
    destroy,
    replace: (value: YoutubeImportLockDocument) => {
      document = value;
    },
  };
}

afterEach(() => vi.restoreAllMocks());

describe('account-scoped YouTube import lock', () => {
  it('prevents concurrent imports and releases only the owned lock', async () => {
    const test = fixture();
    const lock = await acquireYoutubeImportLock(test.db);
    await lock.assertOwned();
    await expect(acquireYoutubeImportLock(test.db)).rejects.toThrow('Another YouTube import');
    await lock.release();
    expect(test.destroy).toHaveBeenCalledOnce();
    await expect(lock.assertOwned()).rejects.toThrow('expired or changed');
  });

  it('rejects expired ownership and permits a new acquisition', async () => {
    const test = fixture();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const lock = await acquireYoutubeImportLock(test.db);
    clock.mockReturnValue(3_602_000);
    await expect(lock.assertOwned()).rejects.toThrow('expired');
    const replacement = await acquireYoutubeImportLock(test.db);
    await replacement.assertOwned();
    await lock.release();
    expect(test.destroy).not.toHaveBeenCalled();
  });

  it('does not treat database outages as an absent lock', async () => {
    const test = fixture();
    test.get.mockRejectedValueOnce(new Error('unavailable'));
    await expect(acquireYoutubeImportLock(test.db)).rejects.toThrow('unavailable');
    expect(test.insert).not.toHaveBeenCalled();
  });
});
