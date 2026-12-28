/**
 * Tests for the pure tag suggestion helpers.
 */
import { describe, expect, it } from 'vitest';

import { filterTagSuggestions, moveSuggestionIndex, resolveEnterTag } from './tag_suggestions';

describe('filterTagSuggestions', () => {
  const known = ['urgent', 'home', 'Work', 'workshop', 'urgent-care'];

  it('matches case-insensitively and drops already-added tags', () => {
    expect(filterTagSuggestions(known, 'ur', ['urgent'])).toEqual(['urgent-care']);
    expect(filterTagSuggestions(known, 'work', [])).toEqual(['Work', 'workshop']);
  });

  it('caps the list at five suggestions', () => {
    const many = ['a', 'ab', 'abc', 'abcd', 'abcde', 'abcdef', 'abcdefg'];
    expect(filterTagSuggestions(many, 'abc', [])).toHaveLength(5);
  });

  it('returns nothing for an empty match set', () => {
    expect(filterTagSuggestions(known, 'zzz', [])).toEqual([]);
  });
});

describe('moveSuggestionIndex', () => {
  it('walks down and wraps at the end', () => {
    expect(moveSuggestionIndex('ArrowDown', -1, 3)).toBe(0);
    expect(moveSuggestionIndex('ArrowDown', 1, 3)).toBe(2);
    expect(moveSuggestionIndex('ArrowDown', 2, 3)).toBe(0);
  });

  it('walks up and wraps at the start', () => {
    expect(moveSuggestionIndex('ArrowUp', 0, 3)).toBe(2);
    expect(moveSuggestionIndex('ArrowUp', 2, 3)).toBe(1);
    expect(moveSuggestionIndex('ArrowUp', -1, 3)).toBe(2);
  });
});

describe('resolveEnterTag', () => {
  it('prefers the highlighted suggestion while the list is open', () => {
    expect(resolveEnterTag(true, 1, ['urgent', 'home'], 'ho')).toBe('home');
  });

  it('falls back to the trimmed entry value', () => {
    expect(resolveEnterTag(true, -1, ['urgent'], ' new ')).toBe('new');
    expect(resolveEnterTag(false, 0, ['urgent'], 'new')).toBe('new');
  });

  it('adds nothing for empty input without a selection', () => {
    expect(resolveEnterTag(true, -1, ['urgent'], '  ')).toBe('');
  });
});
