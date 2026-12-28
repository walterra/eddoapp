# Filter bar parity notes

The ordito filter bar (`filter_bar_view.ts` + `filter_bar_state.ts`) ports the
React todo-filters toolbar (`src/components/todo_filters.tsx` and the filter
components it composes: `todo_filters_row.tsx`, `status_filter.tsx`,
`time_range_filter.tsx`, `time_tracking_filter.tsx`, `tag_filter.tsx`,
`eddo_context_filter.tsx`, `todo_filters_navigation.tsx`,
`view_settings_popover.tsx`, `add_todo_popover.tsx`'s trigger). Persistence
mirrors `hooks/use_filter_preferences.ts` and `hooks/use_view_preferences.ts`.

## Implemented

- **Filters** owned as module-level signals in `filter_bar_state.ts`:
  completion status (all/incomplete/completed), time-tracking state
  (all/tracking/not-tracking), time range (day/week/month/year/all-time/
  custom with explicit bounds), tag selection (chips + suggestions), and
  context selection (chips + suggestions). Value spaces match the React
  components exactly, so stored preferences stay interchangeable.
- **Period navigation** (`period_navigation.ts`): `getPeriodLabel`,
  `navigatePeriod`, and `deriveDateRange` mirror `todo_filters_helpers.ts`
  and `calculateDateRange` (`todo_board_helpers.ts`). Date-range derivation
  reuses the board view's `../board/time_range.ts` (`rangeForSelection`)
  via a name mapping (`current-week` → `week`, …) instead of duplicating the
  rules; custom falls back to the current week when bounds are incomplete
  and all-time is the fixed 2000-2099 window. Prev/next shift the anchor
  date; the label button resets to today; arrow keys navigate
  (`period_keys.ts`, mirroring `use_date_navigation_keys.ts`: disabled for
  all-time, while typing, or with modifier keys held).
- **View settings** (`view_settings.ts`): three-way view-mode switch
  (kanban/table/graph) and a table-columns picker.
- **Add-todo trigger**: opens the shared ordito form popover via
  `openTodoFormPopover({ anchor })` from `../todo_form/todo_form_popover`
  (imported, unmodified).
- **Persistence** (`filter_preferences.ts`): GET `/api/users/profile` reads
  the stored `preferences`; PUT `/api/users/preferences` writes them
  (apiRequest from `src/api/http.ts`). Writes are coalesced and debounced
  (300ms). Column visibility persists through the ordito table's own
  mechanism: `../table/table_preferences.ts`
  (`saveTableColumnIds` → same endpoint, key `tableColumns`), so the table
  view restores the same configuration on its next mount.

## INTEGRATION CONTRACT (host wiring in eddo.tsx)

1. **View-mode signal — islands vs React graph.** `filter_bar_state.ts`
   exports the module-level singleton `filterBar` with `viewMode:
Signal<ViewMode>` and `setViewMode(mode)` (also persists the `viewMode`
   preference). The host must react to `filterBar.viewMode()`:
   - `'kanban'` / `'table'` → render the ordito island markers
     (`data-ordito-island="…"`) for the board/table views.
   - `'graph'` → render the React `TodoGraph` (ordito has no graph view).
     Read it inside an ordito `effect` (or subscribe) and mirror it into React
     state; the setter persists automatically, so the host never needs to
     write `viewMode` itself.
2. **Filter → date range.** The content views derive their query range from
   `deriveDateRange(filterBar.currentDate(), filterBar.timeRange())`
   (`period_navigation.ts`), returning `{ start, end }` in YYYY-MM-DD —
   feed those to `todosInRange()` / the todos query. Re-run on changes to
   `currentDate` or `timeRange`.
3. **Timezone bridge.** The React app passes the profile `timezone`
   (`prefs.timezone ?? getSystemTimeZone()`) into date-sensitive views. The
   filter bar hydrates `filterBar.timeZone: Signal<string>` from stored
   prefs on mount; the host must pass `timeZone()` into every island view
   that does date math (`todo_form`'s `timeZone` option, board activities).
   Hydration is async (profile fetch), so mount the islands after or
   re-read the signal reactively.
4. **Filtering.** `filterBar.status()`, `timeTracking()`, `selectedTags()`,
   `selectedContexts()` are signals the content views must apply (the React
   `TodoFilters` only lifts state; the content components filter). Empty
   tag/context selections mean "no filter".
5. **Columns.** The bar's column picker and the table grid share the
   persisted `tableColumns` preference (ordito column ids from
   `../table/table_columns.ts`). The picker writes on change; the table
   view's existing `applyPersistedColumns` restores on mount. Live sync of
   the grid while both are mounted is not wired — toggling columns applies
   on the table's next mount (gap, see below).

## Known gaps / deviations

- **No preset support.** The React toolbar includes `PresetFilterDropdown`
  (saved filter presets, `use_filter_presets.ts`); the ordito bar does not
  port it yet.
- **Custom range applies only via the Apply button** inside the time-range
  dropdown, matching React; selecting "Custom range" without bounds falls
  back to the current week everywhere (React parity).
- **Column changes apply on the table's next mount** — there is no shared
  live signal between the bar's picker and a mounted grid (the table's
  visibility signals are per-mount).
- **Dropdown panels** are absolutely positioned inside the bar (no
  portal/overlay); long lists can overflow the bar instead of flipping.
  The kit's `popover()`/`dropdown()` overlay would fix this but anchors a
  static trigger label (no reactive count badge), so the bar ships its own
  simple panel pattern.
- **Mount refresh**: the bar refreshes the `contexts`/`tags` aggregation
  resources on mount; the changes bridge (if started by content views)
  invalidates them, but the bar itself does not start a bridge.
- **Keyboard shortcut for add-todo** (React's `enableKeyboardShortcut`) is
  not ported.

## Tests

- `period_navigation.test.ts` — labels, range derivation parity with
  `calculateDateRange`, prev/next shifting, all-time behavior.
- `filter_preferences.test.ts` — profile read, PUT payload, debounced
  coalescing (fake timers), cancel, failure callback.
- `filter_bar_state.test.ts` — defaults, toggle/clear semantics,
  navigation, view-mode signal + persistence, column persistence through
  the table preferences endpoint, hydration/validation round-trip,
  `loadFilterBarPreferences` success/failure.
- `filter_bar_view.test.ts` — mount rendering, hydration on mount, dropdown
  interaction, period navigation (clicks + arrow keys + typing guard),
  tag/context suggestions, add-todo trigger calling the opener with the
  button as anchor.
- `view_settings.test.ts` — view-mode switch signal updates, column
  checkbox toggles and persists.
