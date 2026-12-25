// @vitest-environment node
import type { TodoAlpha4 } from '@eddo/core-server';
import type nano from 'nano';
import { describe, expect, it, vi } from 'vitest';
import type { ToolContext } from './types.js';
import { descriptionHash } from './url_cleanup_storage.js';
import {
  completeUrlCleanup,
  listUrlCleanupJobs,
  readUrlCleanupSource,
} from './url_cleanup_tools.js';

vi.mock('./audit-helper.js', () => ({
  logMcpAudit: vi.fn().mockResolvedValue(undefined),
  pushAuditIdToTodo: vi.fn(),
}));

function fixture() {
  let todo = {
    _id: 'todo',
    _rev: '1-test',
    version: 'alpha4',
    description: 'User notes',
    metadata: {
      'web:sourceCaptureId': 'source',
      'web:cleanupStatus': 'pending',
      'web:cleanupBaseHash': descriptionHash('User notes'),
    },
  } as TodoAlpha4;
  const source = {
    _id: 'source',
    version: 'url_capture_alpha1',
    markdown: 'Raw page',
    sourceUrl: 'https://example.com',
    title: 'Post',
    metadata: { 'web:author': 'Author' },
  };
  const get = vi.fn(async (id: string) => (id === 'todo' ? todo : source));
  const insert = vi.fn(async (updated: TodoAlpha4) => {
    todo = updated;
  });
  const find = vi.fn().mockResolvedValue({ docs: [{ _id: 'todo' }] });
  const db = {
    get,
    insert,
    find,
    createIndex: vi.fn().mockResolvedValue({}),
  } as unknown as nano.DocumentScope<TodoAlpha4>;
  const context: ToolContext = {
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
  return { todo: () => todo, get, insert, find, context, getUserDb: () => db, source };
}

const result = {
  id: 'todo',
  sourceId: 'source',
  markdown: 'Clean post with [link](https://example.com)',
};

describe('URL cleanup storage operations', () => {
  it('reads pending jobs and archived source only through the account database', async () => {
    const test = fixture();
    expect(JSON.parse(await listUrlCleanupJobs(test.context, test.getUserDb)).data.ids).toEqual([
      'todo',
    ]);
    expect(
      JSON.parse(await readUrlCleanupSource('todo', test.context, test.getUserDb)).data.markdown,
    ).toBe('Raw page');
    expect(test.get).toHaveBeenCalledWith('source');
  });

  it('appends clean content after notes and applies an outcome only once', async () => {
    const test = fixture();
    await completeUrlCleanup(result, test.context, test.getUserDb);
    expect(test.todo().description).toBe(`User notes\n\n---\n\n${result.markdown}`);
    expect(test.todo().metadata?.['web:cleanupStatus']).toBe('completed');
    await completeUrlCleanup(result, test.context, test.getUserDb);
    expect(test.insert).toHaveBeenCalledOnce();
    expect(test.source.markdown).toBe('Raw page');
  });

  it('preserves concurrent user edits rather than overwriting them', async () => {
    const test = fixture();
    test.todo().description = 'Edited while cleanup was running';
    await completeUrlCleanup(result, test.context, test.getUserDb);
    expect(test.todo().description).toBe('Edited while cleanup was running');
    expect(test.todo().metadata?.['web:cleanupStatus']).toBe('skipped');
  });

  it('marks cleanup failure without inserting raw content', async () => {
    const test = fixture();
    await completeUrlCleanup({ id: 'todo', sourceId: 'source' }, test.context, test.getUserDb);
    expect(test.todo().description).toBe('User notes');
    expect(test.todo().metadata?.['web:cleanupStatus']).toBe('failed');
  });

  it('does not overwrite a changed source', async () => {
    const test = fixture();
    await completeUrlCleanup({ ...result, sourceId: 'different' }, test.context, test.getUserDb);
    expect(test.insert).not.toHaveBeenCalled();
  });
});
