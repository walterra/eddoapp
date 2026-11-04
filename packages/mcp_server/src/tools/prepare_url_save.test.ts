// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTodoParameters } from './create-todo.js';
import { readUrl } from './jina_reader.js';
import { prepareUrlSave } from './prepare_url_save.js';
import type { ToolContext } from './types.js';

vi.mock('./jina_reader.js', () => ({ readUrl: vi.fn() }));

const context: ToolContext = {
  session: {
    userId: 'url-save',
    dbName: 'url-save',
    username: 'url-save',
    attachmentsDbName: 'attachments',
  },
  log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
};

afterEach(() => vi.clearAllMocks());

describe('automatic URL saves', () => {
  it('captures a read-later link without a model fetch call and reuses the cache', async () => {
    const url = 'https://example.com/automatic-save';
    vi.mocked(readUrl).mockResolvedValue({
      title: 'Extracted title',
      sourceUrl: url,
      markdown: 'Full tweet content',
      metadata: { 'web:provider': 'jina-reader' },
    });
    const args = createTodoParameters.parse({
      title: 'Explicit title',
      context: 'read-later',
      link: url,
    });
    const first = await prepareUrlSave(args, context);
    expect(first).toMatchObject({
      title: 'Explicit title',
      description: 'Full tweet content',
      metadata: { 'web:provider': 'jina-reader' },
    });
    await prepareUrlSave(args, context);
    expect(readUrl).toHaveBeenCalledOnce();
    expect(args.description).toBe('');
  });

  it('preserves the original link and marks extraction failure without provider diagnostics', async () => {
    vi.mocked(readUrl).mockRejectedValue(new Error('secret provider diagnostic'));
    const args = createTodoParameters.parse({
      title: 'Link',
      context: 'read-later',
      link: 'https://example.com/unavailable',
    });
    const result = await prepareUrlSave(args, context);
    expect(result).toMatchObject({
      description: '',
      link: args.link,
      metadata: { 'web:captureStatus': 'unavailable' },
    });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it.each([
    { context: 'work', link: 'https://example.com/reference' },
    { context: 'read-later', description: 'Existing notes', link: 'https://example.com/notes' },
    { context: 'read-later' },
  ])('does not fetch unrelated task links or overwrite existing notes: %j', async (overrides) => {
    const args = createTodoParameters.parse({ title: 'Task', ...overrides });
    expect(await prepareUrlSave(args, context)).toBe(args);
    expect(readUrl).not.toHaveBeenCalled();
  });
});
