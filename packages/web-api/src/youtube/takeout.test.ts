import { describe, expect, it } from 'vitest';

import { extractYoutubeVideoId, parseYoutubeTakeout } from './takeout.js';

const videoId = 'abcdefghijk';
const watch = {
  title: 'Watched Example video',
  titleUrl: `https://www.youtube.com/watch?v=${videoId}`,
  time: '2026-11-08T12:00:00Z',
  subtitles: [{ name: 'Example channel', url: 'https://www.youtube.com/@example' }],
};

describe('extractYoutubeVideoId', () => {
  it.each([
    `https://www.youtube.com/watch?v=${videoId}&list=example`,
    `https://youtube.com/watch?v=${videoId}`,
    `https://m.youtube.com/watch?v=${videoId}`,
    `https://music.youtube.com/watch?v=${videoId}`,
    `https://youtu.be/${videoId}`,
  ])('accepts public video URL %s', (url) => {
    expect(extractYoutubeVideoId(url)).toBe(videoId);
  });

  it.each([
    null,
    {},
    'not a URL',
    `http://youtube.com/watch?v=${videoId}`,
    `https://youtube.com.evil.test/watch?v=${videoId}`,
    `https://example.com/watch?v=${videoId}`,
    `https://user:password@youtube.com/watch?v=${videoId}`,
    `https://youtube.com:444/watch?v=${videoId}`,
    'https://youtube.com/results?search_query=test',
    'https://youtube.com/watch?v=short',
    `https://youtu.be/${videoId}/extra`,
  ])('rejects unsupported input %s', (url) => {
    expect(extractYoutubeVideoId(url)).toBeUndefined();
  });
});

describe('parseYoutubeTakeout', () => {
  it('normalizes watch records and preserves attribution', () => {
    const result = parseYoutubeTakeout([watch]);
    expect(result).toMatchObject({ skipped: 0, duplicates: 0 });
    expect(result.events[0]).toEqual({
      eventId: expect.stringMatching(/^youtube-watch:[a-f0-9]{64}$/),
      externalId: `youtube:${videoId}`,
      videoId,
      title: 'Example video',
      url: watch.titleUrl,
      watchedAt: '2026-11-08T12:00:00.000Z',
      channel: 'Example channel',
    });
  });

  it('deduplicates equivalent timestamps and URLs while preserving rewatches', () => {
    const result = parseYoutubeTakeout([
      watch,
      { ...watch, titleUrl: `https://youtu.be/${videoId}`, time: '2026-11-08T13:00:00+01:00' },
      { ...watch, time: '2026-11-09T12:00:00Z' },
    ]);
    expect(result.duplicates).toBe(1);
    expect(result.events).toHaveLength(2);
    expect(result.events[0].externalId).toBe(result.events[1].externalId);
    expect(result.events[0].eventId).not.toBe(result.events[1].eventId);
  });

  it('skips malformed, deleted, and non-video activity records', () => {
    const result = parseYoutubeTakeout([
      null,
      [],
      {},
      { ...watch, time: 'invalid' },
      { ...watch, time: 123 },
      { ...watch, title: null },
      { title: 'Watched a video that has been removed', time: watch.time },
      { ...watch, titleUrl: 'https://www.youtube.com/results?search_query=test' },
    ]);
    expect(result).toEqual({ events: [], skipped: 8, duplicates: 0 });
  });

  it('accepts records without channel metadata and preserves non-English titles', () => {
    const result = parseYoutubeTakeout([{ ...watch, title: 'Angesehen: Beispiel', subtitles: [] }]);
    expect(result.events[0].title).toBe('Angesehen: Beispiel');
    expect(result.events[0].channel).toBeUndefined();
  });

  it('rejects unsupported top-level formats', () => {
    expect(() => parseYoutubeTakeout({})).toThrow('JSON array');
    expect(parseYoutubeTakeout([])).toEqual({ events: [], skipped: 0, duplicates: 0 });
  });
});
