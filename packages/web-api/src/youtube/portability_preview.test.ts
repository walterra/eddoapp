import { describe, expect, it } from 'vitest';

import { summarizePortabilityActivity } from './portability_preview';

const watch = {
  title: 'Watched Example',
  titleUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
  time: '2026-11-20T07:44:27.689Z',
};

describe('summarizePortabilityActivity', () => {
  it('counts linked watches and selects the latest regardless of input order', () => {
    const records = [
      watch,
      { ...watch, time: '2026-11-19T00:00:00Z' },
      { ...watch, title: 'Searched for Example' },
    ];
    expect(summarizePortabilityActivity(JSON.stringify(records))).toEqual({
      records: 3,
      watchEvents: 2,
      latestWatch: watch.time,
    });
  });

  it('returns zero for recognized activity without valid linked watches', () => {
    const records = [
      null,
      { ...watch, time: 'invalid' },
      { ...watch, titleUrl: 'https://example.org/watch?v=abcdefghijk' },
      { title: watch.title },
    ];
    expect(summarizePortabilityActivity(JSON.stringify(records))).toEqual({
      records: 4,
      watchEvents: 0,
      latestWatch: null,
    });
  });

  it('rejects malformed JSON and unexpected roots', () => {
    expect(() => summarizePortabilityActivity('{')).toThrow('Invalid Google activity JSON');
    expect(() => summarizePortabilityActivity('{}')).toThrow('Expected a Google activity list');
  });
});
