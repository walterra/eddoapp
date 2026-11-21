import type { TodoAlpha4 } from '@eddo/core-shared';
import { describe, expect, it } from 'vitest';

import {
  applyDescriptionCapture,
  ARCHIVE_DESCRIPTION,
  cleanPublisherMarkdown,
  parseDescriptionCapture,
} from './description_enrichment';
import { planYoutubeImport } from './import_plan';
import { testHistorySource, testWatchEvent } from './import_test_fixtures';

const markdown = 'Publisher explanation of the video, with useful details and chapter references.';
function response() {
  return {
    code: 200,
    data: {
      url: 'https://www.youtube.com/watch?v=abcdefghijk',
      content: markdown,
      usage: { tokens: 4000, scaledTokens: 4000, outputTokens: 100, measuredTokens: 100 },
    },
  };
}
function todo(): TodoAlpha4 {
  return {
    ...planYoutubeImport({ source: testHistorySource(), events: [testWatchEvent()] }, []).todos[0],
    _rev: '1-current',
  };
}

describe('publisher-description captures', () => {
  it('preserves raw evidence and distinguishes charged tokens from output length', () => {
    const capture = parseDescriptionCapture(response(), 'abcdefghijk', '2026-11-10T12:00:00Z');
    expect(capture).toMatchObject({
      rawMarkdown: markdown,
      markdown,
      partial: false,
      reportedTokens: 4000,
    });
    expect(capture._id).toMatch(/^youtube-video-capture:[a-f0-9]{64}$/);
    expect(capture.targetSelector).toBe('ytd-watch-metadata #description-inline-expander');
  });

  it('marks clipped or unknown-length results as partial', () => {
    const input = response();
    input.data.usage.outputTokens = 2000;
    expect(parseDescriptionCapture(input, 'abcdefghijk', 'now').partial).toBe(true);
    expect(
      parseDescriptionCapture({ code: 200, data: { content: markdown } }, 'abcdefghijk', 'now')
        .partial,
    ).toBe(true);
  });

  it('makes capture identity depend on the extraction selector', () => {
    const first = parseDescriptionCapture(response(), 'abcdefghijk', 'now');
    const pilot = parseDescriptionCapture(response(), 'abcdefghijk', 'now', {
      targetSelector: 'pilot-selector',
    });
    expect(first._id).not.toBe(pilot._id);
  });

  it('normalizes safe publisher redirects without preserving redirect tokens', () => {
    const link =
      'https://www.youtube.com/redirect?q=https%3A%2F%2Fexample.com%2Fguide&redir_token=secret';
    expect(cleanPublisherMarkdown(`[Guide](${link})`)).toBe('[Guide](https://example.com/guide)');
    expect(
      cleanPublisherMarkdown('[Bad](https://www.youtube.com/redirect?q=javascript%3Aalert)'),
    ).toBe('[Bad](#)');
    expect(cleanPublisherMarkdown('[Bad](https://www.youtube.com/redirect?token=secret)')).toBe(
      '[Bad](#)',
    );
  });

  it('drops YouTube-generated supplementary sections after publisher text', () => {
    expect(cleanPublisherMarkdown(`${markdown}\n\nHow this was made\nAuto-dubbed\nmore`)).toBe(
      markdown,
    );
  });

  it.each([
    'Sign in to confirm you are not a bot',
    '## 80 Comments\nOther people said things',
    'short',
  ])('rejects blocked or unusable content %s', (content) => {
    const input = response();
    input.data.content = content;
    expect(() => parseDescriptionCapture(input, 'abcdefghijk', 'now')).toThrow();
  });

  it('rejects mismatched source videos and failed responses', () => {
    expect(() => parseDescriptionCapture(response(), 'lmnopqrstuv', 'now')).toThrow(
      'different source',
    );
    expect(() =>
      parseDescriptionCapture({ ...response(), code: 422 }, 'abcdefghijk', 'now'),
    ).toThrow('extraction failed');
  });
});

describe('safe application to imported todos', () => {
  it('appends attributed publisher text without changing unrelated fields', () => {
    const original = todo();
    const capture = parseDescriptionCapture(response(), 'abcdefghijk', 'now');
    const result = applyDescriptionCapture(original, capture);
    expect(original.description).toBe(ARCHIVE_DESCRIPTION);
    expect(result.status).toBe('completed');
    expect(result.todo?.description).toContain('## Publisher description');
    expect(result.todo?.description).toContain('not an AI summary');
    expect(result.todo?.active).toEqual({});
    expect(result.todo?.metadata?.['youtube:enrichmentCaptureId']).toBe(capture._id);
    expect(result.todo?.completed).toBe(original.completed);
  });

  it('preserves edited notes and avoids duplicate append operations', () => {
    const capture = parseDescriptionCapture(response(), 'abcdefghijk', 'now');
    expect(applyDescriptionCapture({ ...todo(), description: 'User notes' }, capture)).toEqual({
      status: 'skipped-edited',
    });
    const applied = applyDescriptionCapture(todo(), capture).todo!;
    expect(applyDescriptionCapture(applied, capture)).toEqual({ status: 'unchanged' });
  });

  it('marks truncated publisher descriptions without claiming a full capture', () => {
    const input = response();
    input.data.usage.outputTokens = 2000;
    const result = applyDescriptionCapture(
      todo(),
      parseDescriptionCapture(input, 'abcdefghijk', 'now'),
    );
    expect(result.status).toBe('partial');
    expect(result.todo?.description).toContain('may be truncated');
  });

  it('rejects todo identity mismatches', () => {
    const capture = parseDescriptionCapture(response(), 'abcdefghijk', 'now');
    expect(() => applyDescriptionCapture({ ...todo(), externalId: 'other' }, capture)).toThrow(
      'identity mismatch',
    );
  });
});
