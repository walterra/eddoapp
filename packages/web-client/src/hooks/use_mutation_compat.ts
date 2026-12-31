/**
 * React-view adapter for ordito mutations.
 *
 * Exposes a react-query-mutation-shaped surface (mutate/mutateAsync,
 * isPending/isSuccess/isError, error, data, reset) on top of an ordito
 * Mutation. ordito_react's useOrditoMutation covers pending + invoke but
 * has no reset and no result data (walterra/ordito: mutation reset gap);
 * this adapter adds both so existing callers keep working unchanged.
 * The pending flag subscribes directly (Mutation.pending is Versioned).
 */

import { type Mutation } from '@orditojs/core';
import { useCallback, useState, useSyncExternalStore } from 'react';

import { normalizeError } from './error_normalizer';

/** Lifecycle of a mutation from the caller's view. */
export type MutationStatus = 'idle' | 'pending' | 'error' | 'success';

/** Last settled outcome of a mutation run. */
interface MutationOutcome<O> {
  /** Lifecycle after the last settle; 'idle' after reset. */
  status: MutationStatus;
  /** Error thrown by the last failed run; null when never failed. */
  error: Error | null;
  /** Output of the last successful run. */
  data: O | undefined;
}

/** react-query-mutation-shaped view of an ordito mutation. */
export interface ReactMutationCompat<I, O> {
  /** Fire-and-forget run; errors are recorded, never thrown. */
  mutate: (input: I) => void;
  /** Runs the mutation; resolves with the output, rejects on failure. */
  mutateAsync: (input: I) => Promise<O>;
  /** True while any run of the mutation is in flight. */
  isPending: boolean;
  /** True when the last settle succeeded. */
  isSuccess: boolean;
  /** True when the last settle errored. */
  isError: boolean;
  /** Error thrown by the last failed run; null when never failed. */
  error: Error | null;
  /** Output of the last successful run. */
  data: O | undefined;
  /** Lifecycle state combining pending flag and last outcome. */
  status: MutationStatus;
  /** Clears the recorded outcome (error, data, status). */
  reset: () => void;
}

const IDLE_OUTCOME: MutationOutcome<never> = { status: 'idle', error: null, data: undefined };
/**
 * Adapts an ordito mutation to the react-query mutation surface.
 *
 * @param source referentially stable mutation (useMemo or module constant)
 * @return the mutation-shaped view with pending, outcome, and reset
 */
export function useReactMutation<I, O>(source: Mutation<I, O>): ReactMutationCompat<I, O> {
  const subscribe = useCallback(
    (onStoreChange: () => void) => source.pending.subscribe(onStoreChange),
    [source],
  );
  const getSnapshot = useCallback(() => source.pending.peek(), [source]);
  const isPending = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [outcome, setOutcome] = useState<MutationOutcome<O>>(IDLE_OUTCOME);

  const mutateAsync = useCallback(
    async (input: I): Promise<O> => {
      try {
        const output = await source.run(input);
        setOutcome({ status: 'success', error: null, data: output });
        return output;
      } catch (error) {
        setOutcome({ status: 'error', error: normalizeError(error), data: undefined });
        throw error;
      }
    },
    [source],
  );

  const mutate = useCallback(
    (input: I): void => {
      void mutateAsync(input).catch(() => {
        // mutate() swallows errors like react-query does; the outcome state
        // still records them for error/data reads.
      });
    },
    [mutateAsync],
  );

  const reset = useCallback((): void => setOutcome(IDLE_OUTCOME), []);

  return {
    mutate,
    mutateAsync,
    isPending,
    isSuccess: outcome.status === 'success',
    isError: outcome.status === 'error',
    error: outcome.error,
    data: outcome.data,
    status: isPending ? 'pending' : outcome.status,
    reset,
  };
}
