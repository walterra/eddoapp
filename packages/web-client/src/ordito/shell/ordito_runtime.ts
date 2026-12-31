/**
 * Singleton ordito runtime: the seam that hosts ordito views in the React app.
 *
 * One runtime per page owns two things: the /api/changes bridge (started
 * exactly once, invalidated by the resource layer) and an app-wide effect
 * scope. Host code mounts ordito views through `runInOrditoScope`, so every
 * effect, listener, and resource the view creates is owned by the runtime and
 * dies with `dispose()` — no leaks across logouts or route switches.
 *
 * ## OTEL bridging
 *
 * Ordito effects capture the async context active at CREATION time and
 * restore it around every later (scheduled) body run — the `runWithContext`
 * carrier in @orditojs/core. Wrap the mount call in `runInCorrelatedScope`
 * so effects created during mount (and the fetches they trigger) inherit the
 * interaction's trace context. With no context-zone integration, extract the
 * carrier yourself:
 *
 * ```ts
 * import { context, propagation } from '@opentelemetry/api';
 *
 * const carrier = propagation.extract(context.active(), event);
 * runInCorrelatedScope(carrier, () => mountOrditoIslands(hostElement));
 * ```
 */

import { effectScope, runWithContext, type Scope } from '@orditojs/core';

import { startChangesBridge, type ChangesBridgeOptions } from '../changes_bridge';

/** Handle for the running ordito runtime. */
export interface OrditoRuntime {
  /**
   * Runs `fn` with the runtime scope current, so ordito effects, templates,
   * and resources created during the call are disposed with the runtime.
   * @param fn work to run inside the scope
   * @return whatever `fn` returns
   */
  runInOrditoScope<T>(fn: () => T): T;
  /**
   * Runs `fn` with `carrier` as the active async context (OTEL correlation)
   * inside the runtime scope. Effects created during `fn` capture the
   * carrier and restore it around later runs, so their fetch spans correlate.
   * @param carrier context object (OTEL Context, or any correlation carrier)
   * @param fn work to run correlated and scoped
   * @return whatever `fn` returns
   */
  runInCorrelatedScope<T>(carrier: unknown, fn: () => T): T;
  /** Whether the runtime is running (bridge open, scope alive). */
  isRunning(): boolean;
  /** Closes the changes bridge and disposes the scope. Idempotent. */
  dispose(): void;
}

/**
 * Creates a runtime: starts the changes bridge and allocates the scope.
 * Prefer the singleton accessors unless a test needs isolation.
 *
 * @param options forwarded to startChangesBridge
 * @return a fresh runtime handle
 */
export function createOrditoRuntime(options: ChangesBridgeOptions = {}): OrditoRuntime {
  const scope: Scope = effectScope();
  const bridge = startChangesBridge(options);
  let running = true;

  return {
    runInOrditoScope<T>(fn: () => T): T {
      return scope.run(fn);
    },
    runInCorrelatedScope<T>(carrier: unknown, fn: () => T): T {
      return runWithContext(carrier, () => scope.run(fn));
    },
    isRunning: (): boolean => running,
    dispose(): void {
      if (!running) return;
      running = false;
      bridge.close();
      scope.dispose();
    },
  };
}

/** The page-wide singleton runtime, created on first access. */
let singleton: OrditoRuntime | null = null;

/**
 * Returns the singleton runtime, starting the changes bridge on first call.
 * Subsequent calls reuse the same runtime; options apply to first creation.
 *
 * @param options forwarded to startChangesBridge when the runtime is created
 * @return the active runtime
 */
export function getOrditoRuntime(options: ChangesBridgeOptions = {}): OrditoRuntime {
  singleton ??= createOrditoRuntime(options);
  return singleton;
}

/** Disposes the singleton runtime. Later `getOrditoRuntime` calls recreate it. */
export function disposeOrditoRuntime(): void {
  singleton?.dispose();
  singleton = null;
}

/**
 * Runs `fn` inside the singleton runtime's scope (created on first call).
 * Convenience for host code that just needs ownership, not the handle.
 *
 * @param fn work whose ordito effects belong to the runtime
 * @return whatever `fn` returns
 */
export function runInOrditoScope<T>(fn: () => T): T {
  return getOrditoRuntime().runInOrditoScope(fn);
}

/**
 * Runs `fn` correlated with `carrier` inside the singleton runtime's scope.
 * See the module docs for the OTEL pattern.
 *
 * @param carrier context object for fetch-span correlation
 * @param fn work to run correlated and scoped
 * @return whatever `fn` returns
 */
export function runInCorrelatedScope<T>(carrier: unknown, fn: () => T): T {
  return getOrditoRuntime().runInCorrelatedScope(carrier, fn);
}
