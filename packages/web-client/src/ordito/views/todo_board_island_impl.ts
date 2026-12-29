/**
 * Island mount factory for the ordito board view (lazy view chunk).
 *
 * Paints the board into the marker element with the host settings snapshot:
 * the host reference date anchors the periods, the query range derives from
 * the host time-range selection, and the live changes feed stays connected.
 * The toolbar filter bar's signals feed the board's filtering so context,
 * tag, completion and tracking filters apply live. Loaded only through
 * `todo_board_island.ts`.
 */

import { filterBar } from './filter_bar/filter_bar_state';

import { mount as mountBoard } from './board/board_view';
import { rangeForSelection } from './board/time_range';
import { type OrditoIslandSettings, toTimeRangeSelection } from './island_settings';

/**
 * Mounts the board into `el` with the given host settings.
 *
 * @param el marker element the board renders into
 * @param settings host settings snapshot published by the shell
 * @return teardown disposing template, bindings, scope and changes bridge
 */
export function todoBoardIslandView(el: Element, settings: OrditoIslandSettings): () => void {
  const range = rangeForSelection(settings.now, toTimeRangeSelection(settings.selectedTimeRange));
  return mountBoard(el as HTMLElement, {
    live: true,
    now: settings.now,
    range,
    timeZone: settings.timeZone,
    filters: {
      status: filterBar.status,
      contexts: filterBar.selectedContexts,
      tags: filterBar.selectedTags,
      timeTracking: filterBar.timeTracking,
    },
  });
}
