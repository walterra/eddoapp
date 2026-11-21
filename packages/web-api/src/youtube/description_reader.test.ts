import { afterEach, describe, expect, it, vi } from 'vitest';

import { readYoutubeDescription, YoutubeReaderError } from './description_reader';

const payload = {
  code: 200,
  data: {
    content: 'A useful publisher description with sufficient detail about this video.',
    usage: { tokens: 4000, outputTokens: 100 },
  },
};
afterEach(() => vi.unstubAllGlobals());

describe('bounded Jina description requests', () => {
  it('targets publisher metadata without requesting transcripts or sending Google credentials', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(payload)));
    vi.stubGlobal('fetch', fetchMock);
    const capture = await readYoutubeDescription('abcdefghijk', 'jina-key');
    expect(capture.reportedTokens).toBe(4000);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://r.jina.ai/');
    expect(options?.headers).toMatchObject({
      Authorization: 'Bearer jina-key',
      'X-Max-Tokens': '2000',
      'X-Token-Budget': '4000',
      'X-Target-Selector': 'ytd-watch-metadata #description-inline-expander',
    });
    const body = options?.body as FormData;
    expect(body.get('url')).toBe('https://www.youtube.com/watch?v=abcdefghijk');
    expect(body.get('injectPageScript')).not.toContain('transcript');
    expect(options?.redirect).toBe('error');
  });

  it('returns bounded HTTP errors without leaking provider response bodies', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('private provider diagnostics', { status: 429 })),
    );
    await expect(readYoutubeDescription('abcdefghijk', 'jina-key')).rejects.toMatchObject({
      status: 429,
      message: expect.not.stringContaining('private'),
    });
    expect(new YoutubeReaderError(401).status).toBe(401);
  });

  it('rejects malformed IDs and missing keys before making requests', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(readYoutubeDescription('invalid', 'key')).rejects.toThrow();
    await expect(readYoutubeDescription('abcdefghijk', '')).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('cancels oversized responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('x'.repeat(500_001))),
    );
    await expect(readYoutubeDescription('abcdefghijk', 'key')).rejects.toThrow('size limit');
  });
});
