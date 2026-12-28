# Board view parity notes

The ordito board view (`board_view.ts` + `board_state.ts` + `board_header.ts`)
is a working port of the React week-view Kanban board
(`src/components/todo_board.tsx` and its helpers). It covers the core loop —
todos and activities grouped by GTD context into columns, cards with
title/tags/timer/subtask state, optimistic completion and time-tracking
toggles, drag-and-drop moves, period-based range querying, tag/context/status
filters — but not every edge React feature.

## Implemented

- Columns grouped by context (`buildMergedBoardColumns` mirrors
  `todo_board_helpers.ts`: children dropped, columns sorted by context name,
  date groups sorted by date, rows sorted by title).
- Card: title, tag badges, completion toggle, running-timer indicator driven
  by `activeTodoIdsResource()`.
- Optimistic completion toggle via `toggleCompletedMutation()` with cache
  rollback on failure; cards re-render because completion state participates
  in the keyed item identity.
- **Drag-and-drop** between columns and dates (`board_dnd.ts`): cards are
  `draggable`; a drop on a date group updates the due date (keeping any
  time-of-day suffix) and the context when the target group lives in another
  column; a drop on a column header updates only the context. Moves run
  through `updateTodoMutation()` with optimistic cache writes and rollback;
  no-op drops skip the server call. Drop highlighting uses the
  `ob-board__drop-target` class. ordito ships no DnD primitive
  (walterra/ordito#92), so the dragged-id store lives in `board_dnd.ts`.
- **Time tracking start/stop** on every card (`time_tracking.ts`): mirrors
  `useToggleTimeTrackingMutation` — start adds `{ ISO: null }` to the active
  map, stop stamps the running entry — built on `updateTodoMutation()` plus an
  optimistic patch of the active-ids resource, so the timer flips before the
  server answers and rolls back on failure.
- **Activity items** (`activities.ts` + `board_activity_merge.ts`): keyed
  `orditoKey('todos','activities',startKey,endKey)` resource over
  `fetchActivityTodos`, client-side expansion of active entries (open entries
  count as running until now, timezone-aware UTC window via
  `getUtcRangeForTimeZoneDate`), merged into date groups like
  `todo_board_helpers.ts` (deduplicated per date group, activity-only rows,
  per-date and per-context duration aggregates via
  `getFormattedDurationForActivities`).
- **Subtask rendering** (`board_children.ts` + `board_subtasks_popover.ts`):
  batched `orditoKey('todos','subtask-counts',…)` resource feeds the
  `n/m` count indicator on cards (single request for all visible parents, like
  `useSubtaskCountsForParents`); clicking it opens a ui-components popover
  backed by the per-parent `orditoKey('todos','children',…)` resource (like
  `useChildTodos`, sorted by title). Dismissal: outside click or Escape.
- **Tag filter UI** in the header: chips fed by `tagsResource()`, multi-select,
  wired into `BoardFilter.tags`.
- **Custom time ranges** (`time_range.ts`): day/week/month/year periods,
  all-time (2000-01-01 → 2099-12-31), and custom bounds with an Apply form —
  mirroring `calculateDateRange` in `todo_board_helpers.ts`. Prev/next shift
  by the selected period's unit; all-time disables navigation.
- Date-range query from the current week (`todosInRange`), prev/next and
  "Today" navigation.
- Filters: completion status (all/open/done), context chips fed by
  `contextsResource()`.
- Live updates: `startChangesBridge()` invalidates the `["todos"]` prefix on
  every server change event; dispose closes the bridge and tears down the
  effect scope.

## Integration contract (eddo.tsx, read-only)

The React board receives `currentDate` and `selectedTimeRange` props from
`eddo.tsx` and derives everything from them. The ordito board owns that state
internally instead — the equivalent surface is `mount(container, options)`:

- `BoardViewOptions.now` — replaces the `currentDate` prop: the reference date
  every period derives from and the anchor "Today" re-selects.
- `BoardViewOptions.range` — optional initial query range (defaults to the
  week containing `now`).
- `BoardViewOptions.timeZone` — IANA zone for activity windows (defaults to
  the system zone); the React board gets this from its prefs.
- `BoardViewOptions.live` — connects the changes bridge (disable in tests).

Period selection (`TimeRangeSelection`), filters, and the tag/context
selections are signals inside `board_state.ts`, driven by the header UI — no
caller needs to own them. A future integration that wants to persist or
restore the selection externally should expose `state.selection` /
`state.setRange` rather than re-deriving ranges per render.

## Parity gaps

- **No notes/attachments/metadata** affordances on cards, no context editing,
  no `formatted_message` formatting of context names.
- **No download-json link**, no outdated-todos warning, no database error
  banner/loading spinner: on fetch error the board renders its empty state
  (cache keeps last good data via ordito's SWR semantics).
- **Checkbox semantics**: the complete control is a `role="checkbox"` button
  with reactive `aria-checked` instead of a native `<input type="checkbox">`,
  because ordito's `html` bindings cannot set the `checked` property
  reactively.
- **No empty-state copy variants** (filters vs. first todo) — a single static
  empty notice.
- **Activity-only rows are read-only**: the React `TodoListElement` renders
  full controls on them too; the ordito row shows title + tracker icon only.
- **Subtask popover lists children without actions** (no completion toggle or
  flyout open); the React popover opens the todo flyout on child click.
- **Dragging is pointer-only**: no keyboard-accessible move fallback.

## Styling

The view uses its own semantic `ob-*` classes (no Tailwind, no flowbite) plus
`oc-*` classes from `@orditojs/ui-components` (button, badge, popover). No
stylesheet ships with the module yet; `ob-*` rules still need a home in the
app's CSS.
