import { describe, expect, it } from 'vitest';

import { testHistoryCell } from './import_test_fixtures';
import { createHtmlHistoryParser, parseTakeoutTimestamp } from './takeout_html';

describe('Takeout timestamp conversion', () => {
  it.each([
    ['Nov 8, 2026, 1:00:00 PM CET', '2026-11-08T12:00:00.000Z'],
    ['Jul 8, 2026, 1:00:00 PM CEST', '2026-07-08T11:00:00.000Z'],
    ['Nov 8, 2026, 12:00:00 AM UTC', '2026-11-08T00:00:00.000Z'],
    ['Nov 8, 2026, 12:00:00 PM GMT', '2026-11-08T12:00:00.000Z'],
  ])('honors explicit timezone in %s', (text, expected) => {
    expect(parseTakeoutTimestamp(text)).toBe(expected);
  });

  it.each([
    'Nov 8, 2026, 0:00:00 AM CET',
    'Nov 31, 2026, 1:00:00 PM CET',
    'Nov 8, 2026, 1:99:00 PM CET',
    'Nov 8, 2026, 1:00:99 PM CET',
    'Nov 8, 2026, 1:00:00 PM PST',
    'invalid',
  ])('rejects invalid or unsupported timestamp %s', (text) => {
    expect(() => parseTakeoutTimestamp(text)).toThrow();
  });
});

describe('streaming Takeout HTML', () => {
  it('parses entity-encoded cells across arbitrary chunk boundaries', () => {
    const parser = createHtmlHistoryParser();
    const html = testHistoryCell();
    for (let i = 0; i < html.length; i += 7) parser.write(html.slice(i, i + 7));
    const result = parser.finish();
    expect(result).toMatchObject({ records: 1, skipped: 0 });
    expect(result.events[0]).toMatchObject({
      title: 'Example & video',
      channel: 'Example creator',
      watchedAt: '2026-11-08T12:00:00.000Z',
      videoId: 'abcdefghijk',
    });
  });

  it('excludes community posts and searches even when they contain video links', () => {
    const parser = createHtmlHistoryParser();
    parser.write(testHistoryCell().replace('Watched&nbsp;', 'Searched for '));
    parser.write(testHistoryCell().replace('/watch?v=abcdefghijk', '/post/example'));
    expect(parser.finish()).toEqual({ records: 2, skipped: 2, events: [] });
  });

  it('preserves rewatches as separate event identities', () => {
    const parser = createHtmlHistoryParser();
    parser.write(testHistoryCell());
    parser.write(testHistoryCell('Nov 8, 2026, 2:00:00 PM CET'));
    const { events } = parser.finish();
    expect(events).toHaveLength(2);
    expect(events[0].eventId).not.toBe(events[1].eventId);
    expect(events[0].externalId).toBe(events[1].externalId);
  });

  it('rejects ambiguous and oversized records', () => {
    const parser = createHtmlHistoryParser();
    const html = testHistoryCell().replace(
      '<br>',
      '<a href="https://www.youtube.com/watch?v=lmnopqrstuv">Second</a><br>',
    );
    expect(() => parser.write(html)).toThrow('Ambiguous');
    const oversized = createHtmlHistoryParser();
    expect(() =>
      oversized.write(testHistoryCell().replace('Example &amp; video', 'x'.repeat(100_001))),
    ).toThrow('size limit');
  });

  it('fails closed for unsupported export layouts', () => {
    const parser = createHtmlHistoryParser();
    parser.write('<html><body>No supported history</body></html>');
    expect(() => parser.finish()).toThrow('No supported history');
  });
});
