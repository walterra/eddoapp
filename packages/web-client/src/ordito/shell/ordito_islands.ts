/**
 * Island registration and the single mount entry point for ordito views.
 *
 * An island is a `[data-ordito-island="<name>"]` element in host React markup
 * that ordito mounts into. Register a name with `registerIsland` (the loader
 * is a dynamic import, so view code splits out of the initial bundle), then
 * call `mountOrditoIslands(root)` once from a React `useEffect` after auth.
 * The returned disposer tears down everything the scan mounted; core tracks
 * mounted elements globally, so re-scans are idempotent.
 *
 * ```ts
 * registerIsland('todo-week', () =>
 *   import('../views/todo_week').then((m) => m.todoWeekView),
 * );
 * ```
 */

import { defineIsland, effectScope, mountIslands } from '@orditojs/core';

import { injectUiStyles } from './style_injection';

/** Mounts an already-loaded ordito view into `el`; returns its teardown. */
export type IslandViewMount = (el: Element) => () => void;

/** Lazy view loader; a dynamic import keeps the view out of the initial chunk. */
export type IslandViewLoader = () => Promise<IslandViewMount>;

/**
 * Registers (or replaces) the island definition for `name`. The view module
 * loads on first mount of a matching marker; a teardown that arrives after
 * the island unmounted is never rendered.
 *
 * @param name island id selected by `[data-ordito-island="<name>"]`
 * @param load dynamic import resolving the view's mount factory
 */
export function registerIsland(name: string, load: IslandViewLoader): void {
  defineIsland((el: Element) => {
    const scope = effectScope();
    let disposed = false;
    let teardown: (() => void) | undefined;

    void load().then(
      (mountView: IslandViewMount) => {
        if (disposed) return;
        scope.onDispose(() => {
          teardown?.();
          teardown = undefined;
        });
        try {
          scope.run(() => {
            teardown = mountView(el);
          });
        } catch (error) {
          scope.dispose();
          console.error(`ordito: island "${name}" failed to mount:`, error);
        }
      },
      (error: unknown) => {
        console.error(`ordito: island "${name}" failed to load:`, error);
      },
    );

    return () => {
      disposed = true;
      scope.dispose();
    };
  }, name);
}

/**
 * Scans `root` for island markers and mounts every unmounted one. Injects
 * the ui-components stylesheet first (idempotent), so views render themed.
 *
 * Core ≥ 0.11.1 matches a marker on the scan root itself (ordito#135/
 * PR #136); the React host relies on that — it passes the marker element
 * itself (containerRef.current) as the scan root.
 *
 * @param root element to scan (typically the host component's container)
 * @return disposer that unmounts what this scan mounted; idempotent
 */
export function mountOrditoIslands(root: HTMLElement): () => void {
  injectUiStyles();
  const scan = mountIslands(root);
  return () => scan.dispose();
}
