// @vitest-environment node
import type { TodoAlpha4 } from '@eddo/core-server';
import type nano from 'nano';
import { describe, expect, it, vi } from 'vitest';
import { createTodoParameters, executeCreateTodo } from './create-todo.js';
import type { ToolContext } from './types.js';
import { storeCapture } from './url_capture_store.js';

vi.mock('./audit-helper.js', () => ({
  logMcpAudit: vi.fn().mockResolvedValue(undefined),
  pushAuditIdToTodo: vi.fn(),
}));

function fixture() {
  const context: ToolContext = {
    session: {
      userId: 'alice',
      username: 'alice',
      dbName: 'alice',
      attachmentsDbName: 'attachments',
    },
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
  const insert = vi.fn().mockResolvedValue({ ok: true });
  const db = {
    insert,
    createIndex: vi.fn().mockResolvedValue({}),
  } as unknown as nano.DocumentScope<TodoAlpha4>;
  const couch = { db: { get: vi.fn().mockResolvedValue({}) } } as unknown as nano.ServerScope;
  return { context, insert, db, couch };
}

describe('captured URL todo creation', () => {
  it('archives raw Markdown separately and queues cleanup while preserving user notes', async () => {
    const test = fixture();
    const markdown = '# Page\n\nRaw page with navigation.';
    const reference = storeCapture('alice', {
      sourceUrl: 'https://example.com',
      title: 'Page',
      markdown,
      metadata: { 'web:provider': 'jina-reader' },
    });
    const result = await executeCreateTodo(
      createTodoParameters.parse({
        title: 'Explicit title',
        description: 'User notes',
        urlCaptureRef: reference,
        context: 'read-later',
      }),
      test.context,
      () => test.db,
      test.couch,
    );
    expect(JSON.parse(result).data.urlCleanupStatus).toBe('pending');
    expect(test.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: `url_capture_${reference}`,
        markdown,
        version: 'url_capture_alpha1',
      }),
    );
    expect(test.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Explicit title',
        description: 'User notes',
        link: 'https://example.com',
        metadata: expect.objectContaining({
          'web:cleanupStatus': 'pending',
          'web:provider': 'jina-reader',
        }),
      }),
    );
  });

  it('queues cached captures when callers create empty read-later links directly', async () => {
    const test = fixture();
    const url = 'https://example.com/direct-save';
    storeCapture('alice', { sourceUrl: url, title: 'Page', markdown: 'Raw post', metadata: {} });
    await executeCreateTodo(
      createTodoParameters.parse({
        title: 'Post',
        context: 'read-later',
        link: url,
      }),
      test.context,
      () => test.db,
      test.couch,
    );
    expect(test.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Post',
        description: '',
        metadata: expect.objectContaining({ 'web:cleanupStatus': 'pending' }),
      }),
    );
  });

  it('does not insert when an explicit capture is missing', async () => {
    const test = fixture();
    await expect(
      executeCreateTodo(
        createTodoParameters.parse({
          title: 'Page',
          urlCaptureRef: 'a4eb6e51-20c6-43ea-8a5b-7a205c983339',
        }),
        test.context,
        () => test.db,
        test.couch,
      ),
    ).rejects.toThrow('fetch the URL again');
    expect(test.insert).not.toHaveBeenCalled();
  });
});
