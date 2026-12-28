# Board view parity notes

The ordito board view (`board_view.ts` + `board_state.ts` + `board_header.ts`)
is a working port of the React week-view Kanban board
(`src/components/todo_board.tsx` and its helpers). It covers the core loop —
todos and activities grouped by GTD context into columns, cards with
title/tags/timer/subtask state, optimistic completion and time-tracking
toggles, drag-and-drop moves with a keyboard fallback, period-based range
querying, tag/context/status filters, a mutation error banner — but not every
edge React feature.

## Implemented

- Columns grouped by context (`buildMergedBoardColumns` mirrors
  `todo_board_helpers.ts`: children dropped, columns sorted by context name,
  date groups sorted by date, rows sorted by title).
- Card: title, tag badges, completion toggle, running-timer indicator driven
  by `activeTodoIdsResource()`.
- Optimistic completion toggle via `toggleCompletedMutation()` with cache
  rollback on failure; cards re-render because completion state participates
  in the keyed item identity.
- **Drag-and-drop** between columns and dates, with a **keyboard fallback**
  (`board_dnd.ts`): cards are drag sources and date groups / column headers
  are drop zones, built on ordito's `draggable()`/`dropZone()` primitives
  (@orditojs/core). Moves share one code path — a drop on a date group updates the due
  date (keeping any time-of-day suffix) and the context when the target group
  lives in another column; a drop on a column header updates only the context.
  Moves run through `updateTodoMutation()` with optimistic cache writes and
  rollback; no-op drops skip the server call.
  - **Keyboard move mode** (from the primitives): every card is focusable
    (`tabindex="0"`); Space (or Enter) grabs it (`ob-card--grabbed`,
    `aria-grabbed="true"`), arrow keys walk the registered drop zones in
    document order highlighting them with `ob-board__drop-target`, Enter
    commits the same move a mouse drop performs, Escape (or Space again)
    cancels. The primitive's keyboard handler only reacts to keys pressed on
    the draggable element itself, so Enter/Space on a card's inner buttons
    activates just that control (@orditojs/core 0.11.0); the element→binding
    sync lives in `wireBoardDnd`, which rebinds cards and zones whenever the
    merged columns change.
- **Error banner** (`board_errors.ts` + `board_error_banner.ts`): the board
  keeps one reactive error slot; completion toggle, time-tracking, and move
  failures report into it (plus `console.error`) and render as a dismissible
  `role="alert"` banner above the columns, mirroring the React board's
  DatabaseErrorMessage / per-card ErrorDisplay. Fetch-level errors still fall
  back to the empty state (the cache keeps last good data via ordito's SWR
  semantics).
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
  `useChildTodos`, sorted by title). Dismissal: the `popover()` built-in outside-click and
  Escape dismissal (@orditojs/core 0.11.0), with the indicator button exempt
  from the outside test.
- **Tag filter UI** in the header: chips fed by `tagsResource()`, multi-select,
  wired into `BoardFilter.tags`.
- **Card affordances** (`board_card.ts`): the external-link button React's
  `TodoListElement` shows on todos carrying a `link` (opens in a new tab,
  `rel="noreferrer"`), and the board's `download json` link
  (`generateTodosDownloadUrl` parity: a `data:text/json` URL of the range
  todos, `download="todos.json"`).
- **Read-only activity rows**: activity-only rows carry title + tracker icon
  only — no completion checkbox, tracker button, subtask indicator, or drag
  bindings — mirroring React's `activityOnly` branches in
  `todo_list_element.tsx` (which render none of those controls either).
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

- **No notes/attachments/metadata affordances on cards** — React's board cards
  don't expose them either: notes/attachments live in the `TodoFlyout` (opened
  by the title click, not ported — it needs the React flyout context), and
  attachments are served from `/api/attachments`, outside this view's
  `/api/todos*` + `/api/activities` surface. Context editing is likewise flyout/
  table-only in React. `FormattedMessage` is an identity component
  (`SHUFFLE = false`), so there is no `formatted_message` behavior to port.
- **No outdated-todos warning** — React's `useOutdatedTodos` only holds state
  no surface renders; nothing to port.
- **No full-page fetch error fallback / loading spinner**: on fetch error the
  board renders its empty state (cache keeps last good data via ordito's SWR
  semantics); mutation failures do surface in the error banner.
- **Checkbox semantics**: the complete control is a `role="checkbox"` button
  with reactive `aria-checked` instead of a native `<input type="checkbox">`,
  because ordito's `html` bindings cannot set the `checked` property
  reactively.
- **No empty-state copy variants** (filters vs. first todo) — a single static
  empty notice.
- **Subtask popover lists children without actions** (no completion toggle or
  flyout open); the React popover opens the todo flyout on child click.
- **Keyboard move mode walks zones, not rows**: arrow keys step through
  drop zones in document order (column header, then date groups) rather than
  a column-aware grid; the primitive's scheme, not board code.

## Styling

The view uses its own semantic `ob-*` classes (no Tailwind, no flowbite) plus
`oc-*` classes from `@orditojs/ui-components` (button, badge, popover). No
stylesheet ships with the module yet; `ob-*` rules still need a home in the
app's CSS. Drag state classes follow the same scheme: `ob-card--grabbed`
(keyboard grab) and `ob-board__drop-target` (drop-zone highlight, shared by
pointer hover and keyboard target).
