/**
 * Bridge for ordito reads that expose no direct subscription surface.
 *
 * Resources (and, by typing, mutation pending flags) offer tracked reads
 * but no subscribe method, unlike kernel Signal which implements
 * Versioned. This module adapts a tracked read into the plain
 * subscribe/unsubscribe shape React's useSyncExternalStore expects by
 * running the read inside a scoped kernel effect: the effect records the
 * read's dependencies, re-runs batched on the kernel scheduler when they
 * change, and calls the React change handler after each run. Disposing
 * the scope on unmount stops the re-runs.
 *
 * The read passed here must be side-effect-free for React's render phase
 * budget: it is only ever called from effect bodies (commit time), never
 * during render.
 */

import { effect, effectScope } from '@orditojs/core';

/**
 * Adapts a tracked ordito read into a useSyncExternalStore subscribe
 * function.
 *
 * Runs `read` immediately inside a scoped effect and re-runs it (batched
 * by the kernel scheduler) whenever the read's dependencies change,
 * calling `onChange` after each run. The first run happens synchronously
 * during subscribe, so the first snapshot is established before React
 * reads it.
 *
 * @param read Tracked ordito read (e.g. a Resource or a signal).
 * @param onChange React store-change handler, called after each effect run.
 * @returns Unsubscribe function disposing the effect and its scope.
 */
export function subscribeViaEffect(read: () => unknown, onChange: () => void): () => void {
  const scope = effectScope();
  scope.run(() => {
    effect(() => {
      read();
      onChange();
    });
  });
  return () => scope.dispose();
}
