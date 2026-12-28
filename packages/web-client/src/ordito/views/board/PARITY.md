# Board view parity notes

The ordito board view (`board_view.ts`) is a working port of the React week-view
Kanban board (`src/components/todo_board.tsx` and its helpers). It covers the
core loop — todos grouped by GTD context into columns, cards with title/tags/
timer state, optimistic completion toggling, week-range querying — but not
every edge React feature.

## Implemented

- Columns grouped by context (`buildBoardColumns` mirrors
  `todo_board_helpers.ts`: children dropped, columns sorted by context name,
  date groups sorted by date, cards sorted by title).
- Card: title, tag badges, completion toggle, running-timer indicator driven
  by `activeTodoIdsResource()`.
- Optimistic completion toggle via `toggleCompletedMutation()` with cache
  rollback on failure; cards re-render because completion state participates
  in the keyed item identity.
- Date-range query from the current week (`todosInRange`), prev/next week and
  "Today" navigation.
- Filters: completion status (all/open/done), context chips fed by
  `contextsResource()`.
- Live updates: `startChangesBridge()` invalidates the `["todos"]` prefix on
  every server change event; dispose closes the bridge and tears down the
  effect scope.

## Parity gaps

- **No drag-and-drop** between columns or dates.
- **No time tracking start/stop** UI on cards; the card only _shows_ a running
  tracker (the React `TodoListElement` starts/stops trackers inline).
- **No activity items**: the React board merges `Activity` records with todos
  (activity-only rows, per-date and per-context durations). The ordito board
  renders todos only and shows no duration aggregates.
- **No subtask rendering** (`subtask_indicator`, `subtasks_popover`); child
  todos are filtered out like the React main view, but without nesting UI.
- **No tag filter UI** in the header (the filter criteria support tags, but
  the view passes an empty tag selection).
- **No custom time ranges**: only week-granular navigation; React offers
  day/month/year/all-time and custom ranges.
- **No notes/attachments/metadata** affordances on cards, no context editing,
  no `formatted_message` formatting of context names.
- **No download-json link**, no outdated-todos warning, no database error
  banner/loading spinner: on fetch error the board renders its empty state
  (cache keeps last good data via ordito's SWR semantics).
- **Checkbox semantics**: the complete control is a `role="checkbox"` button
  with reactive `aria-checked` instead of a native `<input type="checkbox">`,
  because ordito's `html` bindings cannot set the `checked` property
  reactively.
- No empty-state copy variants (filters vs. first todo) — a single static
  empty notice.

## Styling

The view uses its own semantic `ob-*` classes (no Tailwind, no flowbite) plus
`oc-*` classes from `@orditojs/ui-components` (button, badge). No stylesheet
ships with the module yet; `ob-*` rules still need a home in the app's CSS.
