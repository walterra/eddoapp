/**
 * Authenticated app bridge: mounts the ordito app shell into the host.
 *
 * React keeps only the bootstrap role (client.tsx: root, auth gate, theme)
 * and the graph/profile interop slots; the shell itself lives in
 * ordito/views/app_shell. Each mount resets the ordito caches so every
 * user starts with an empty resource cache (the former per-user
 * QueryClient recreation).
 */
import { type FC, useEffect, useRef } from 'react';

import { resetOrditoCaches } from './ordito/cache_reset';
import { appShellView } from './ordito/views/app_shell/app_shell_view';
// Registers the migrated ordito islands (todo-board, todo-table); the view
// chunks themselves load lazily on first marker mount.
import './ordito/views/islands';

/**
 * Mounts the ordito app shell; the container is a plain host element the
 * shell fills (header, filter bar, content container, sidebars).
 *
 * @return the shell host element
 */
export const Eddo: FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    resetOrditoCaches();
    const el = containerRef.current;
    return el === null ? undefined : appShellView(el);
  }, []);
  return <div data-testid="eddo-app" ref={containerRef} />;
};
