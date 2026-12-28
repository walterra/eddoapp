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
 * The scan root itself is included when it carries the marker attribute:
 * core's mountIslands (0.11.0) resolves candidates via querySelectorAll,
 * which excludes the root — a marker passed as its own scan root would be
 * silently skipped (ordito#135). We mount the root directly in that case.
 *
 * @param root element to scan (typically the host component's container)
 * @return disposer that unmounts what this scan mounted; idempotent
 */
export function mountOrditoIslands(root: HTMLElement): () => void {
  injectUiStyles();
  const ISLAND_ATTR = 'data-ordito-island';
  const mountRoot = root.hasAttribute(ISLAND_ATTR) ? root.parentElement : root;
  if (mountRoot === null) return () => undefined;
  const scan = mountIslands(mountRoot);
  return () => scan.dispose();
}
