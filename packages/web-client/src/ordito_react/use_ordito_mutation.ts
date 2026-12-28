/**
 * React hook consuming an ordito mutation.
 *
 * Mirrors the mutation's tracked pending flag into React state through a
 * scoped effect bridge (ordito's Mutation type hides pending's subscribe
 * method even though the runtime object is a kernel Signal), and wraps
 * run() in an invoke() that records errors as component state.
 */

import { type Mutation } from '@orditojs/core';
import { useCallback, useState, useSyncExternalStore } from 'react';

import { subscribeViaEffect } from './effect_bridge';

/** React-friendly surface of an ordito mutation. */
export interface OrditoMutationResult<I, O> {
  /** True while any run of the mutation is in flight. */
  isPending: boolean;
  /** Last error thrown by invoke; null when the last run succeeded or never ran. */
  error: unknown;
  /** Runs the mutation with `input`; resolves with the mutation's output. */
  invoke: (input: I) => Promise<O>;
}

/**
 * Exposes an ordito mutation's pending flag and run() to React.
 *
 * The mutation must be referentially stable across renders (module-level
 * constant or useMemo) — invoke() delegates to mutation.run(), so
 * concurrent runs compose per ordito's semantics (pending stays true
 * until the last concurrent run ends). invoke() rejects with the mutation
 * error after recording it, letting callers handle failures locally.
 *
 * @param source The mutation to expose.
 * @returns { isPending, error, invoke } mirrored into React state.
 */
export function useOrditoMutation<I, O>(source: Mutation<I, O>): OrditoMutationResult<I, O> {
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeViaEffect(() => source.pending(), onStoreChange),
    [source],
  );
  const getSnapshot = useCallback(() => source.pending.peek(), [source]);
  const isPending = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [error, setError] = useState<unknown>(null);
  const invoke = useCallback(
    async (input: I): Promise<O> => {
      setError(null);
      try {
        return await source.run(input);
      } catch (runError) {
        setError(runError);
        throw runError;
      }
    },
    [source],
  );
  return { isPending, error, invoke };
}
