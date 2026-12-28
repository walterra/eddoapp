/**
 * React hook consuming a plain ordito signal.
 *
 * Kernel Signals implement Versioned (subscribe + monotonic version), so
 * this hook subscribes directly — no effect bridge needed. Signal writes
 * notify subscribers synchronously and commit a new value, so peek is a
 * valid getSnapshot with stable identity between changes.
 */

import { type Signal } from '@orditojs/core';
import { useCallback, useSyncExternalStore } from 'react';

/**
 * Mirrors an ordito signal into React render state.
 *
 * The signal must be referentially stable across renders (module-level
 * constant or useMemo). Writes with an Object.is-equal value do not
 * notify and therefore do not re-render.
 *
 * @param source The signal to mirror.
 * @returns The signal's current value; re-renders on every committed write.
 */
export function useOrditoSignal<T>(source: Signal<T>): T {
  const subscribe = useCallback(
    (onStoreChange: () => void) => source.subscribe(onStoreChange),
    [source],
  );
  const getSnapshot = useCallback(() => source.peek(), [source]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
