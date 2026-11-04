// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { executeFetchUrl, fetchUrlParameters } from './fetch_url.js';
import { readUrl } from './jina_reader.js';
import type { ToolContext } from './types.js';

vi.mock('./jina_reader.js', () => ({ readUrl: vi.fn() }));

function context(owner: string): ToolContext {
  return {
    session: { userId: owner, dbName: owner, username: owner, attachmentsDbName: 'attachments' },
    log: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  };
}

afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('fetchUrl cached paging', () => {
  it('reconstructs the captured Markdown without another Reader call', async () => {
    const markdown = 'navigation\n'.repeat(300) + '| Day 30 | Final theme |\n';
    const url = 'https://example.com/paging';
    vi.mocked(readUrl).mockResolvedValue({
      title: 'Page',
      sourceUrl: url,
      markdown,
      metadata: { 'web:truncated': 'false' },
    });
    const owner = context('paging');
    const first = JSON.parse(await executeFetchUrl({ url }, owner)).data;
    expect(first).toMatchObject({
      offset: 0,
      totalChars: markdown.length,
      nextOffset: 2000,
      previewTruncated: true,
      metadata: { 'web:truncated': 'false' },
    });
    const second = JSON.parse(
      await executeFetchUrl({ url, offset: first.nextOffset, limit: 12000 }, owner),
    ).data;
    expect(first.preview + second.preview).toBe(markdown);
    expect(second).toMatchObject({ nextOffset: null, previewTruncated: false });
    expect(second.urlCaptureRef).toBe(first.urlCaptureRef);
    expect(readUrl).toHaveBeenCalledOnce();
    const beyond = JSON.parse(await executeFetchUrl({ url, offset: 99999 }, owner)).data;
    expect(beyond).toMatchObject({ preview: '', offset: markdown.length, nextOffset: null });
  });

  it('does not reuse captures across accounts', async () => {
    const url = 'https://example.com/owners';
    vi.mocked(readUrl).mockResolvedValue({
      title: 'Page',
      sourceUrl: url,
      markdown: 'text',
      metadata: {},
    });
    await executeFetchUrl({ url }, context('owner-a'));
    await executeFetchUrl({ url }, context('owner-b'));
    expect(readUrl).toHaveBeenCalledTimes(2);
  });

  it('refetches after cache expiry', async () => {
    vi.useFakeTimers();
    const url = 'https://example.com/expiry';
    vi.mocked(readUrl).mockResolvedValue({
      title: 'Page',
      sourceUrl: url,
      markdown: 'text',
      metadata: {},
    });
    const owner = context('expiry');
    await executeFetchUrl({ url }, owner);
    vi.advanceTimersByTime(60 * 60 * 1000 + 1);
    await executeFetchUrl({ url }, owner);
    expect(readUrl).toHaveBeenCalledTimes(2);
  });

  it.each([{ offset: -1 }, { offset: 1.5 }, { limit: 0 }, { limit: 12001 }])(
    'rejects invalid page bounds %j',
    (bounds) => {
      expect(() => fetchUrlParameters.parse({ url: 'https://example.com', ...bounds })).toThrow();
    },
  );
});
