import { describe, expect, it } from 'vitest';

import { readPortabilityWatches, wholeSecondEventId } from './portability_import_preview';

const watch = {
  title: 'Watched Example',
  titleUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
  time: '2026-11-20T07:44:27.689Z',
};

describe('readPortabilityWatches', () => {
  it('excludes non-watch activity and deduplicates exact records', () => {
    const events = readPortabilityWatches(
      JSON.stringify([watch, watch, { ...watch, title: 'Searched for Example' }]),
    );
    expect(events).toHaveLength(1);
    expect(events[0].watchedAt).toBe(watch.time);
  });

  it('compares with Takeout precision without changing event identity', () => {
    const [precise, whole] = readPortabilityWatches(
      JSON.stringify([watch, { ...watch, time: '2026-11-20T07:44:27Z' }]),
    );
    expect(precise.eventId).not.toBe(whole.eventId);
    expect(wholeSecondEventId(precise)).toBe(whole.eventId);
  });
});
