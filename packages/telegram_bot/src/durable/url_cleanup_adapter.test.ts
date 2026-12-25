import { describe, expect, it, vi } from 'vitest';
import type { ToolBridgeOptions } from './tools.js';
import { createUrlCleanupAdapter } from './url_cleanup_adapter.js';

function fixture() {
  const invoke = vi.fn();
  const authorizeTool = vi.fn().mockResolvedValue({ username: 'alice', mcpApiKey: 'fresh-key' });
  const options: ToolBridgeOptions = {
    username: 'alice',
    authorizeTool,
    client: {
      tools: ['listUrlCleanupJobs', 'readUrlCleanupSource', 'completeUrlCleanup'].map((name) => ({
        name,
        description: name,
        inputSchema: {},
      })),
      invoke,
      close: vi.fn(),
    },
  };
  return { options, invoke, authorizeTool, adapter: createUrlCleanupAdapter(options)! };
}

describe('URL cleanup MCP adapter', () => {
  it('revalidates credentials and parses complete archived content without chat output truncation', async () => {
    const test = fixture();
    test.invoke
      .mockResolvedValueOnce({ structuredContent: { data: { ids: ['todo'] } } })
      .mockResolvedValueOnce({
        structuredContent: {
          data: {
            id: 'todo',
            sourceId: 'source',
            sourceUrl: 'https://example.com',
            title: 'Page',
            markdown: 'x'.repeat(30000),
          },
        },
      });
    expect(await test.adapter.next()).toBe('todo');
    test.authorizeTool.mockResolvedValue({ username: 'alice', mcpApiKey: 'rotated-key' });
    expect((await test.adapter.load('todo'))?.markdown).toHaveLength(30000);
    expect(test.invoke).toHaveBeenLastCalledWith(
      'readUrlCleanupSource',
      { id: 'todo' },
      { username: 'alice', mcpApiKey: 'rotated-key' },
    );
  });

  it('rejects failed operations and mismatched job identities', async () => {
    const test = fixture();
    test.invoke.mockResolvedValueOnce({ isError: true }).mockResolvedValueOnce({
      data: {
        id: 'other',
        sourceId: 'source',
        sourceUrl: 'https://example.com',
        title: 'Page',
        markdown: 'post',
      },
    });
    await expect(test.adapter.next()).rejects.toThrow('MCP operation failed');
    await expect(test.adapter.load('todo')).rejects.toThrow('identity mismatch');
    test.authorizeTool.mockRejectedValue(new Error('revoked'));
    await expect(
      test.adapter.complete({ id: 'todo', sourceId: 'source', markdown: 'clean' }),
    ).rejects.toThrow('revoked');
    expect(test.invoke).toHaveBeenCalledTimes(2);
  });
});
