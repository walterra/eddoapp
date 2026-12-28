import { describe, expect, it } from 'vitest';

import {
  type HostTimeRange,
  type OrditoIslandSettings,
  peekOrditoIslandSettings,
  setOrditoIslandSettings,
  toTimeRangeSelection,
  whenOrditoIslandSettings,
} from './island_settings';

/** Builds a settings snapshot for the tests. */
const makeSettings = (timeZone: string): OrditoIslandSettings => ({
  now: new Date('2026-04-15T12:00:00Z'),
  selectedTimeRange: { type: 'current-week' },
  timeZone,
});

describe('toTimeRangeSelection', () => {
  it('maps host period names onto the board period type', () => {
    const ranges: [HostTimeRange['type'], string][] = [
      ['current-day', 'day'],
      ['current-week', 'week'],
      ['current-month', 'month'],
      ['current-year', 'year'],
      ['all-time', 'all-time'],
      ['custom', 'custom'],
    ];
    for (const [hostType, boardType] of ranges) {
      expect(toTimeRangeSelection({ type: hostType }).type).toBe(boardType);
    }
  });

  it('carries custom bounds through unchanged', () => {
    const selection = toTimeRangeSelection({
      endDate: '2026-04-30',
      startDate: '2026-04-01',
      type: 'custom',
    });
    expect(selection).toEqual({ endDate: '2026-04-30', startDate: '2026-04-01', type: 'custom' });
  });
});

describe('island settings bridge', () => {
  it('returns undefined from the peek before any publish', () => {
    expect(peekOrditoIslandSettings()).toBeUndefined();
  });

  it('awaits the first publish before resolving', async () => {
    const waiting = whenOrditoIslandSettings();
    expect(peekOrditoIslandSettings()).toBeUndefined();
    const settings = makeSettings('Europe/Berlin');
    setOrditoIslandSettings(settings);
    await expect(waiting).resolves.toBe(settings);
  });

  it('resolves immediately with the latest snapshot after a publish', async () => {
    const first = makeSettings('Europe/Berlin');
    setOrditoIslandSettings(first);
    const second = makeSettings('America/New_York');
    setOrditoIslandSettings(second);
    await expect(whenOrditoIslandSettings()).resolves.toBe(second);
    expect(peekOrditoIslandSettings()).toBe(second);
  });
});
