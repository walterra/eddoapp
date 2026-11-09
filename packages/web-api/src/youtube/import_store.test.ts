import type { BulkFetchDocsWrapper, BulkModifyDocsWrapper, DocumentScope, MangoQuery } from 'nano';
import { describe, expect, it, vi } from 'vitest';

import { planYoutubeImport } from './import_plan';
import { createYoutubeImportStore, type YoutubeImportDocument } from './import_store';
import { testHistorySource, testWatchEvent } from './import_test_fixtures';

function fixture() {
  const documents = new Map<string, YoutubeImportDocument>();
  const fetch = vi.fn(async ({ keys }: BulkFetchDocsWrapper) => ({
    rows: keys.map((key) =>
      documents.has(key)
        ? { key, id: key, doc: structuredClone(documents.get(key)) }
        : { key, error: 'not_found' },
    ),
  }));
  const find = vi.fn(async (query: MangoQuery) => ({
    docs: query.bookmark ? [] : [...documents.values()].filter((doc) => doc.version === 'alpha4'),
    bookmark: 'end',
  }));
  const bulk = vi.fn(async ({ docs }: BulkModifyDocsWrapper) => {
    for (const doc of docs as YoutubeImportDocument[])
      documents.set(doc._id, { ...structuredClone(doc), _rev: '1-test' });
    return docs.map((doc: YoutubeImportDocument) => ({ id: doc._id, rev: '1-test', ok: true }));
  });
  const authorize = vi.fn(async () => undefined);
  const db = { fetch, find, bulk } as unknown as DocumentScope<YoutubeImportDocument>;
  const store = createYoutubeImportStore({ db, authorize });
  const data = { source: testHistorySource(), events: [testWatchEvent()] };
  return { documents, fetch, find, bulk, authorize, store, data };
}

describe('YouTube import persistence', () => {
  it('archives source, then events, then todos and performs zero writes on rerun', async () => {
    const test = fixture();
    const first = planYoutubeImport(test.data, []);
    expect(await test.store.apply(first)).toEqual({
      sourceCreated: 1,
      eventsCreated: 1,
      eventsExisting: 0,
      todosWritten: 1,
    });
    expect(test.bulk.mock.calls.map(([body]) => body.docs[0].version)).toEqual([
      'youtube_history_source_alpha1',
      'youtube_watch_event_alpha1',
      'alpha4',
    ]);
    const existing = await test.store.findTodos([testWatchEvent().externalId]);
    const repeated = planYoutubeImport(test.data, existing);
    test.bulk.mockClear();
    expect(await test.store.apply(repeated)).toEqual({
      sourceCreated: 0,
      eventsCreated: 0,
      eventsExisting: 1,
      todosWritten: 0,
    });
    expect(test.bulk).not.toHaveBeenCalled();
  });

  it('bounds serial event batches to 100 documents', async () => {
    const test = fixture();
    test.data.events = Array.from({ length: 250 }, (_, index) =>
      testWatchEvent(
        'abcdefghijk',
        new Date(Date.parse('2026-11-08T12:00:00Z') + index * 1000).toISOString(),
      ),
    );
    const summary = await test.store.apply(planYoutubeImport(test.data, []));
    expect(summary.eventsCreated).toBe(250);
    expect(test.bulk.mock.calls.every(([body]) => body.docs.length <= 100)).toBe(true);
  });

  it('rejects document ID collisions during read-only preflight', async () => {
    const test = fixture();
    const plan = planYoutubeImport(test.data, []);
    test.documents.set(plan.todos[0]._id, { ...plan.todos[0], externalId: 'unrelated' });
    await expect(test.store.preflight(plan)).rejects.toThrow('already exists');
    expect(test.bulk).not.toHaveBeenCalled();
  });

  it('preserves tombstones rather than resurrecting deleted archive todos', async () => {
    const test = fixture();
    const plan = planYoutubeImport(test.data, []);
    test.fetch.mockResolvedValueOnce({
      rows: [{ key: plan.todos[0]._id, id: plan.todos[0]._id, doc: undefined }],
    });
    await expect(test.store.apply(plan)).rejects.toThrow('already exists or was deleted');
    expect(test.bulk).not.toHaveBeenCalled();
  });

  it('rejects immutable source ownership mismatches', async () => {
    const test = fixture();
    test.documents.set(test.data.source._id, {
      ...test.data.source,
      ownerChannelId: 'different-owner',
    });
    await expect(test.store.apply(planYoutubeImport(test.data, []))).rejects.toThrow(
      'identity mismatch',
    );
    expect(test.bulk).not.toHaveBeenCalled();
  });

  it('stops before writing when account authorization fails', async () => {
    const test = fixture();
    test.authorize.mockRejectedValueOnce(new Error('suspended'));
    await expect(test.store.apply(planYoutubeImport(test.data, []))).rejects.toThrow('suspended');
    expect(test.bulk).not.toHaveBeenCalled();
  });

  it('detects per-document bulk failures instead of reporting success', async () => {
    const test = fixture();
    const response = test.bulk.getMockImplementation()!;
    test.bulk
      .mockImplementationOnce(response)
      .mockImplementationOnce(async () => [{ id: 'event', rev: '', ok: false, error: 'conflict' }]);
    const plan = planYoutubeImport(test.data, []);
    await expect(test.store.apply(plan)).rejects.toThrow('resumable');
    expect([...test.documents.values()].map((doc) => doc.version)).toEqual([
      'youtube_history_source_alpha1',
    ]);
    expect(await test.store.apply(plan)).toMatchObject({
      sourceCreated: 0,
      eventsCreated: 1,
      todosWritten: 1,
    });
  });
});
