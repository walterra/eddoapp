/**
 * Island mount factory for the ordito table view (lazy view chunk).
 *
 * Derives the query range from the host settings snapshot, builds the table
 * controller over it, and mounts the table with the host display timezone.
 * Loaded only through `todo_table_island.ts`.
 */

import { createTodoTableController } from './table/table_grid';
import { mountTodoTable } from './table/table_view';

import { rangeForSelection } from './board/time_range';
import { openFlyout } from './flyout/flyout_state';
import { type OrditoIslandSettings, toTimeRangeSelection } from './island_settings';

/**
 * Mounts the table into `el` with the given host settings.
 *
 * Row-action "Edit todo" opens the ordito flyout in edit mode (the host
 * flyout is a module singleton, so the island wires it directly). The
 * dependency-graph drilldown stays host-owned — the table view stops at
 * the `onShowDependencies` callback and the grid has no graph rendering or
 * navigation state — so that menu item stays hidden.
 *
 * @param el marker element the table renders into
 * @param settings host settings snapshot published by the shell
 * @return teardown disposing template, popovers and scroll wiring
 */
export function todoTableIslandView(el: Element, settings: OrditoIslandSettings): () => void {
  const range = rangeForSelection(settings.now, toTimeRangeSelection(settings.selectedTimeRange));
  const controller = createTodoTableController(range.start, range.end);
  return mountTodoTable(el, {
    controller,
    onEdit: (todo): void => openFlyout(todo, 'edit'),
    timeZone: settings.timeZone,
  });
}
