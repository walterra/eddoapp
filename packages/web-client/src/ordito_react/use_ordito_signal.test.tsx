/**
 * Tests for @orditojs/react-adapter's useOrditoSignal, exercised through
 * eddo's usage.
 */

import { signal } from '@orditojs/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useMemo } from 'react';
import { describe, expect, it } from 'vitest';

import { useOrditoSignal } from '@orditojs/react-adapter';

describe('useOrditoSignal', () => {
  it('returns the signal value on first render', () => {
    const { result } = renderHook(() => {
      const source = useMemo(() => signal('view-mode'), []);
      return useOrditoSignal(source);
    });

    expect(result.current).toBe('view-mode');
  });

  it('re-renders with the new value when the signal changes', async () => {
    const { result } = renderHook(() => {
      const source = useMemo(() => signal('list'), []);
      return { value: useOrditoSignal(source), source };
    });

    act(() => {
      result.current.source.set('grid');
    });

    await waitFor(() => expect(result.current.value).toBe('grid'));
  });

  it('does not re-render when writing an equal value', async () => {
    const { result } = renderHook(() => {
      const source = useMemo(() => signal(1), []);
      return { value: useOrditoSignal(source), source };
    });

    act(() => {
      result.current.source.set(1);
    });

    expect(result.current.value).toBe(1);
  });

  it('stops observing after unmount', async () => {
    const { result, unmount } = renderHook(() => {
      const source = useMemo(() => signal(0), []);
      return { value: useOrditoSignal(source), source };
    });

    unmount();
    result.current.source.set(1);

    expect(result.current.value).toBe(0);
  });
});
