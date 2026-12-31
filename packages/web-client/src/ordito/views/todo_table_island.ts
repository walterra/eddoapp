/**
 * Island registration for the ordito table view (`todo-table`).
 *
 * The loader awaits the host settings snapshot before importing the view
 * chunk, so the table mounts with the host timezone and range (see
 * island_settings.ts). The registration is pulled in once through
 * `../islands.ts`.
 */

import { registerIsland } from '../shell/ordito_islands';

import { whenOrditoIslandSettings } from './island_settings';

registerIsland('todo-table', async () => {
  const settings = await whenOrditoIslandSettings();
  const impl = await import('./todo_table_island_impl');
  return (el: Element): (() => void) => impl.todoTableIslandView(el, settings);
});
