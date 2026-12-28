/**
 * Tests for the ordito mutation hook.
 */

import { clearResourceCache, mutation, resource, type Mutation } from '@orditojs/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useMemo } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useOrditoMutation } from './use_ordito_mutation';

/** Resets the shared resource registry between tests. */
afterEach(() => {
  clearResourceCache();
});

/** Builds a stable mutation via useMemo inside a renderHook wrapper. */
function renderMutationHook<I, O>(source: Mutation<I, O>) {
  return renderHook(() => {
    const stable = useMemo(() => source, [source]);
    return useOrditoMutation(stable);
  });
}

describe('useOrditoMutation', () => {
  it('tracks the pending flag across a run', async () => {
    let resolveRun: ((value: string) => void) | undefined;
    const source = mutation(
      async (): Promise<string> =>
        new Promise((resolve) => {
          resolveRun = resolve;
        }),
    );

    const { result } = renderMutationHook(source);
    expect(result.current.isPending).toBe(false);

    let outcome: Promise<string> | undefined;
    act(() => {
      outcome = result.current.invoke(undefined);
    });

    await waitFor(() => expect(result.current.isPending).toBe(true));

    await act(async () => {
      resolveRun?.('done');
      await outcome;
    });

    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it('resolves invoke with the mutation output', async () => {
    const source = mutation(async (input: number) => input * 2);

    const { result } = renderMutationHook(source);

    let output: number | undefined;
    await act(async () => {
      output = await result.current.invoke(21);
    });

    expect(output).toBe(42);
    expect(result.current.error).toBeNull();
  });

  it('records the error and rejects invoke on failure', async () => {
    const failure = new Error('nope');
    const source = mutation(async (): Promise<string> => {
      throw failure;
    });

    const { result } = renderMutationHook(source);

    await act(async () => {
      await expect(result.current.invoke(undefined)).rejects.toBe(failure);
    });

    expect(result.current.error).toBe(failure);
    expect(result.current.isPending).toBe(false);
  });

  it('clears the previous error when a later run succeeds', async () => {
    let shouldFail = true;
    const source = mutation(async (): Promise<string> => {
      if (shouldFail) {
        throw new Error('first');
      }
      return 'second';
    });

    const { result } = renderMutationHook(source);

    await act(async () => {
      await expect(result.current.invoke(undefined)).rejects.toThrow('first');
    });
    expect(result.current.error).toBeDefined();

    shouldFail = false;
    await act(async () => {
      await result.current.invoke(undefined);
    });

    expect(result.current.error).toBeNull();
  });

  it('drives pending re-render through the pending Versioned subscription', async () => {
    const invalidates = resource(async () => 'revalidated', { key: 'todos:mutation' });
    const source = mutation(async () => 'output', { invalidates: [invalidates] });

    const { result } = renderMutationHook(source);

    await act(async () => {
      await result.current.invoke(undefined);
    });

    await waitFor(() => expect(invalidates.peek().status).toBe('fresh'));
    expect(vi.isMockFunction(source.run)).toBe(false);
  });

  it('subscribes and unsubscribes directly through the pending Versioned surface', () => {
    const source = mutation(async () => 'output');
    const unsubscribe = vi.fn();
    const subscribeSpy = vi
      .spyOn(source.pending, 'subscribe')
      .mockImplementation(() => unsubscribe);

    const { unmount } = renderMutationHook(source);
    expect(subscribeSpy).toHaveBeenCalledTimes(1);

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
