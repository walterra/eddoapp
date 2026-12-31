/**
 * Tests for the board error store: message formatting and the
 * report/dismiss lifecycle of the reactive error slot.
 */
import { describe, expect, it } from 'vitest';

import { createBoardErrorStore, formatErrorMessage } from './board_errors';

describe('formatErrorMessage', () => {
  it('uses the error message for Error instances', () => {
    expect(formatErrorMessage(new Error('conflict'))).toBe('conflict');
  });

  it('falls back for empty-message errors and non-Error values', () => {
    expect(formatErrorMessage(new Error(''))).toBe('Unknown error');
    expect(formatErrorMessage('boom')).toBe('boom');
    expect(formatErrorMessage(null)).toBe('Unknown error');
    expect(formatErrorMessage({ code: 1 })).toBe('Unknown error');
  });
});

describe('createBoardErrorStore', () => {
  it('starts with no error', () => {
    const store = createBoardErrorStore();
    expect(store.error()).toBeNull();
  });

  it('reports failures as a display message', () => {
    const store = createBoardErrorStore();
    store.report('Could not update todo', new Error('conflict'));
    expect(store.error()?.message).toBe('Could not update todo: conflict');
  });

  it('replaces earlier errors and dismisses back to null', () => {
    const store = createBoardErrorStore();
    store.report('Could not update todo', new Error('first'));
    store.report('Could not move todo', new Error('second'));
    expect(store.error()?.message).toContain('second');

    store.dismiss();
    expect(store.error()).toBeNull();
  });
});
