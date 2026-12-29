/**
 * Tests for the time-range periods: range derivation per period and custom
 * fallback.
 */
import { describe, expect, it } from 'vitest';

import { monthRange, rangeForSelection, weekRange, yearRange } from './time_range';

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
