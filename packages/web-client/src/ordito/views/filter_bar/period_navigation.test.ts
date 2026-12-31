/**
 * Tests for period navigation: label formatting, date-range derivation
 * (reusing the board's time_range rules), and prev/next period shifting.
 */
import { describe, expect, it } from 'vitest';

import type { TimeRange } from './filter_bar_types';
import {
  canNavigate,
  customRangeDays,
  deriveDateRange,
  getPeriodLabel,
  navigatePeriod,
  toBoardPeriod,
} from './period_navigation';

describe('toBoardPeriod', () => {
  it('maps every React period name onto its board counterpart', () => {
    expect(toBoardPeriod('current-day')).toBe('day');
    expect(toBoardPeriod('current-week')).toBe('week');
    expect(toBoardPeriod('current-month')).toBe('month');
    expect(toBoardPeriod('current-year')).toBe('year');
    expect(toBoardPeriod('all-time')).toBe('all-time');
    expect(toBoardPeriod('custom')).toBe('custom');
  });
});

describe('deriveDateRange', () => {
  const reference = new Date(2026, 11, 24, 12, 0); // Thu Dec 24 2026

  it('derives a single day for current-day', () => {
    expect(deriveDateRange(reference, { type: 'current-day' })).toEqual({
      start: '2026-12-24',
      end: '2026-12-24',
    });
  });

  it('derives the Monday-based week for current-week', () => {
    expect(deriveDateRange(reference, { type: 'current-week' })).toEqual({
      start: '2026-12-21',
      end: '2026-12-27',
    });
  });

  it('derives the calendar month for current-month', () => {
    expect(deriveDateRange(reference, { type: 'current-month' })).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
    });
  });

  it('derives the calendar year for current-year', () => {
    expect(deriveDateRange(reference, { type: 'current-year' })).toEqual({
      start: '2026-01-01',
      end: '2026-12-31',
    });
  });

  it('returns the fixed all-time window', () => {
    expect(deriveDateRange(reference, { type: 'all-time' })).toEqual({
      start: '2000-01-01',
      end: '2099-12-31',
    });
  });

  it('uses explicit bounds for complete custom ranges', () => {
    expect(
      deriveDateRange(reference, {
        type: 'custom',
        startDate: '2026-01-05',
        endDate: '2026-02-05',
      }),
    ).toEqual({ start: '2026-01-05', end: '2026-02-05' });
  });

  it('falls back to the current week for incomplete custom ranges', () => {
    expect(deriveDateRange(reference, { type: 'custom' })).toEqual({
      start: '2026-12-21',
      end: '2026-12-27',
    });
  });
});

describe('getPeriodLabel', () => {
  const reference = new Date(2026, 11, 24, 12, 0);

  it('formats day, week, month, and year labels', () => {
    expect(getPeriodLabel(reference, { type: 'current-day' })).toBe('Dec 24, 2026');
    expect(getPeriodLabel(reference, { type: 'current-week' })).toBe('CW52');
    expect(getPeriodLabel(reference, { type: 'current-month' })).toBe('Dec 2026');
    expect(getPeriodLabel(reference, { type: 'current-year' })).toBe('2026');
  });

  it('formats custom and all-time labels', () => {
    expect(getPeriodLabel(reference, { type: 'all-time' })).toBe('All Time');
    expect(getPeriodLabel(reference, { type: 'custom' })).toBe('Custom Range');
    expect(
      getPeriodLabel(reference, {
        type: 'custom',
        startDate: '2026-01-05',
        endDate: '2026-02-05',
      }),
    ).toBe('Jan 5 - Feb 5, 2026');
  });
});

describe('navigatePeriod', () => {
  const reference = new Date(2026, 11, 24, 12, 0);

  it('shifts by one day/week/month/year per direction', () => {
    expect(navigatePeriod(reference, { type: 'current-day' }, 'next')).toEqual(
      new Date(2026, 11, 25, 12, 0),
    );
    expect(navigatePeriod(reference, { type: 'current-week' }, 'prev')).toEqual(
      new Date(2026, 11, 17, 12, 0),
    );
    expect(navigatePeriod(reference, { type: 'current-month' }, 'next')).toEqual(
      new Date(2027, 0, 24, 12, 0),
    );
    expect(navigatePeriod(reference, { type: 'current-year' }, 'next')).toEqual(
      new Date(2027, 11, 24, 12, 0),
    );
  });

  it('shifts custom ranges by their day span', () => {
    const custom: TimeRange = { type: 'custom', startDate: '2026-01-01', endDate: '2026-01-11' };
    expect(navigatePeriod(reference, custom, 'next')).toEqual(new Date(2026, 11, 24 + 10, 12, 0));
    expect(navigatePeriod(reference, custom, 'prev')).toEqual(new Date(2026, 11, 14, 12, 0));
  });

  it('keeps all-time anchored', () => {
    expect(navigatePeriod(reference, { type: 'all-time' }, 'next')).toBe(reference);
  });

  it('computes custom range day spans', () => {
    expect(
      customRangeDays({ type: 'custom', startDate: '2026-01-01', endDate: '2026-01-11' }),
    ).toBe(10);
    expect(customRangeDays({ type: 'custom' })).toBe(0);
  });

  it('disables navigation for all-time only', () => {
    expect(canNavigate({ type: 'all-time' })).toBe(false);
    expect(canNavigate({ type: 'current-week' })).toBe(true);
    expect(canNavigate({ type: 'custom' })).toBe(true);
  });
});
