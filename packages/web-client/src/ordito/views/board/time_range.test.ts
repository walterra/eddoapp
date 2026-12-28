/**
 * Tests for the board time-range periods: range derivation per period,
 * period-aware shifting, custom fallback, and header labels.
 */
import { describe, expect, it } from 'vitest';

import {
  addMonths,
  formatRangeLabel,
  monthRange,
  rangeForSelection,
  shiftRangeByPeriod,
  weekRange,
  yearRange,
} from './time_range';

describe('addMonths', () => {
  it('adds whole months within a year', () => {
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-01-31', -1)).toBe('2025-12-31');
  });

  it('clamps overflowing days to the month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
  });
});

describe('range derivation', () => {
  const reference = new Date(2026, 11, 23); // Wednesday 2026-12-23

  it('derives the day period from the reference date', () => {
    expect(rangeForSelection(reference, { type: 'day' })).toEqual({
      start: '2026-12-23',
      end: '2026-12-23',
    });
  });

  it('derives the Monday-based week period', () => {
    expect(rangeForSelection(reference, { type: 'week' })).toEqual({
      start: '2026-12-21',
      end: '2026-12-27',
    });
    expect(weekRange(reference)).toEqual(rangeForSelection(reference, { type: 'week' }));
  });

  it('derives month and year periods', () => {
    expect(monthRange(reference)).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(yearRange(reference)).toEqual({ start: '2026-01-01', end: '2026-12-31' });
    expect(rangeForSelection(reference, { type: 'month' })).toEqual(monthRange(reference));
    expect(rangeForSelection(reference, { type: 'year' })).toEqual(yearRange(reference));
  });

  it('spans the fixed all-time window', () => {
    expect(rangeForSelection(reference, { type: 'all-time' })).toEqual({
      start: '2000-01-01',
      end: '2099-12-31',
    });
  });

  it('uses custom bounds when complete, the current week otherwise', () => {
    expect(
      rangeForSelection(reference, {
        type: 'custom',
        startDate: '2026-11-01',
        endDate: '2026-11-30',
      }),
    ).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(rangeForSelection(reference, { type: 'custom' })).toEqual(
      rangeForSelection(reference, { type: 'week' }),
    );
    expect(rangeForSelection(reference, { type: 'custom', startDate: '2026-11-01' })).toEqual(
      rangeForSelection(reference, { type: 'week' }),
    );
  });
});

describe('shiftRangeByPeriod', () => {
  it('shifts day ranges one day per step', () => {
    const range = { start: '2026-12-23', end: '2026-12-23' };
    expect(shiftRangeByPeriod(range, 'day', 1)).toEqual({
      start: '2026-12-24',
      end: '2026-12-24',
    });
    expect(shiftRangeByPeriod(range, 'day', -1)).toEqual({
      start: '2026-12-22',
      end: '2026-12-22',
    });
  });

  it('shifts week and custom ranges by weeks', () => {
    const range = { start: '2026-12-21', end: '2026-12-27' };
    expect(shiftRangeByPeriod(range, 'week', 1)).toEqual({
      start: '2026-12-28',
      end: '2027-01-03',
    });
    expect(shiftRangeByPeriod(range, 'custom', -1)).toEqual({
      start: '2026-12-14',
      end: '2026-12-20',
    });
  });

  it('shifts month ranges by calendar months with clamping', () => {
    const range = { start: '2026-01-31', end: '2026-02-28' };
    expect(shiftRangeByPeriod(range, 'month', 1)).toEqual({
      start: '2026-02-28',
      end: '2026-03-28',
    });
  });

  it('shifts year ranges by calendar years', () => {
    expect(shiftRangeByPeriod({ start: '2026-01-01', end: '2026-12-31' }, 'year', 1)).toEqual({
      start: '2027-01-01',
      end: '2027-12-31',
    });
  });

  it('leaves all-time and zero steps untouched', () => {
    const allTime = { start: '2000-01-01', end: '2099-12-31' };
    expect(shiftRangeByPeriod(allTime, 'all-time', 1)).toBe(allTime);
    const week = { start: '2026-12-21', end: '2026-12-27' };
    expect(shiftRangeByPeriod(week, 'week', 0)).toBe(week);
  });
});

describe('formatRangeLabel', () => {
  const range = { start: '2026-12-21', end: '2026-12-27' };

  it('labels all-time and bounded selections', () => {
    expect(formatRangeLabel({ type: 'all-time' }, range)).toBe('All time');
    expect(formatRangeLabel({ type: 'custom' }, range)).toBe('2026-12-21 → 2026-12-27');
    expect(formatRangeLabel({ type: 'week' }, range)).toBe('2026-12-21 → 2026-12-27');
  });
});
