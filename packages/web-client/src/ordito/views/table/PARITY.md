# Table view — parity notes

The ordito port of eddo's React table view (`src/components/todo_table*.tsx`,
`todo_table_data.ts`) lives in this directory:

| React original                                              | Ordito port                                                             |
| ----------------------------------------------------------- | ----------------------------------------------------------------------- |
| TanStack Table + `useTableData`                             | `table_grid.ts` (`createGrid` + `createTodoTableController`)            |
| `todo_table_columns.tsx`                                    | `table_columns.ts` (pure defs + `cellText`)                             |
| `todo_table.tsx` / `todo_table_content.tsx`                 | `table_view.ts` (`todoTableView`, `mountTodoTable`)                     |
| react-query + `/api/changes` refetch                        | keyed resources + changes-bridge invalidation                           |
| (no virtualization by default)                              | `virtualKeyed` over the grid's windowed source                          |
| `todo_table_context_group.tsx`                              | `table_grouping.ts` + native `createGrid` groupBy (headers + durations) |
| `todo_table_columns.tsx` StatusCell                         | `row_actions.ts` (completion toggle + copy-ID)                          |
| `todo_table_row_actions_menu.tsx`                           | `row_actions.ts` (`rowActionsMenu` on ui-components dropdown)           |
| `todo_table_title_cell.tsx` / DueDateCell                   | `editable_cells.ts` (inline title/scheduled-time/due editing)           |
| `tags_popover.tsx` / `subtasks_popover.tsx`                 | `popovers.ts` (ui-components popover() trigger mode)                    |
| `use_parent_child.ts`                                       | `children.ts` (keyed `/api/todos/children` resource)                    |
| `todo_table_child_row.tsx` + `todo_table_expand_toggle.tsx` | `table_expansion.ts` (expansion state + child-row flattening)           |
| `bulk_due_date_popover.tsx`                                 | `selection_bar.ts` (bulk due date on the toolbar)                       |
| `use_view_preferences.ts`                                   | `table_preferences.ts` (GET profile / PUT preferences)                  |
| `use_active_timer.ts`                                       | `table_grid.ts` (`tick` signal) + `table_cells.ts`                      |

## Covered

- Columns: status (completion toggle + copy-ID), id, title, context,
  subtasks (count), tags, due, completed, repeat, link, description,
  active (live duration), actions. Repeat renders "N days" (or "-"),
  description renders its text (or "-"), link renders an external anchor
  (or "-"); none of the three is inline-editable, matching the React
  table (those columns are display-only there).
- Sort: header click cycles none → asc → desc → none, stable across selection.
- Per-column filters as plain signals (`grid.filters[columnId]`).
- Multi-selection: per-row checkboxes, select-all header toggle, bulk
  toolbar (bulk due date / complete / delete with confirmation / clear).
  The bulk due-date control writes the date to every selected _incomplete_
  todo (skipping todos already carrying it) through `updateTodoMutation`,
  mirroring `BulkDueDatePopover`'s filtering.
- Selection persists across grid rebuilds, keyed by todo id
  (`selectedTodoIds` / `rowIdsForTodoIds` in `table_grid.ts`).
- Pagination: page controls (prev/next, "Page X of Y", page-size select)
  bound to the grid signals; the windowed source applies the page window.
- Column configuration persistence: the gear popover toggles visibility and
  persists through PUT /api/users/preferences (`tableColumns`); the stored
  list is restored on startup (GET /api/users/profile).
- Column widths: `TodoTableController.columnWidths` (signal of per-column
  px overrides) with per-column defaults on the specs (`TableColumnSpec.width`,
  mirroring the React column sizes); `setColumnWidth` updates the signal and
  persists through PUT /api/users/preferences (`tableColumnSizes`), and
  startup restores stored sizes. Header and cell wrappers bind their width
  reactively. Caveat: web-api's `updatePreferencesSchema` currently discards
  undeclared keys, so width persistence is inert until the server declares
  `tableColumnSizes` (server-side change, outside this directory); reads
  return null and the defaults apply meanwhile. No drag-resize UI exists yet
  (the React table defines static sizes without resizing either); hosts call
  `setColumnWidth` to drive it.
- Context grouping: native `createGrid` groupBy (`groupBy: { column: 'context',
aggregate }`, walterra/ordito#100) — group headers carry the per-context
  summed duration and row count from the aggregate; group headers appear in
  alphabetical context order because the controller orders the source rows by
  context (`sortTodosByContext`, stable — rows keep grid order within a
  section); empty contexts count as the default context. Group headers stay
  visible for the current page window; collapsing a group
  (`grid.toggleGroup(key)`) emits its header alone. When the user sorts by a
  column other than context, group order follows first appearance in the
  sorted set (native groupBy semantics). A group's header duration sums all
  its members, not just the rows on the current page.
- Row actions: completion toggle, copy-ID (clipboard with fallback),
  start/stop time tracking, delete with confirmation modal; "Edit todo"
  menu item when the host supplies `onEdit`; "Show dependencies" menu item
  when the host supplies `onShowDependencies`.
- Editable cells: inline title/due editing (double-click, Enter/blur saves
  through `updateTodoMutation`, Escape cancels, empty/unchanged writes
  skipped), plus scheduled-time editing in the title cell: the
  scheduled-time prefix (formatted via `formatScheduledTimeForTimeZone`
  into the display timezone, with `±1d` day offsets) opens a `HH:mm`
  input; saving writes `scheduledTime` and `scheduledTimeZone` (null when
  cleared), mirroring the React TitleCell. The display timezone comes from
  the view's `timeZone` option and defaults to the system zone (React uses
  the user-profile timezone from context; hosts can pass their own).
- Live ticking duration: the active column formats `getActiveDuration` and
  re-renders each second while any todo tracks time (`tick` signal);
  non-tracking todos render a static duration or `0m`.
- Popovers: tags and subtasks popovers per row on ui-components `popover()`
  trigger mode (walterra/ordito#99): caller-owned open signal, anchored to
  the built-in trigger, dismissal (outside click, Escape) built in — no
  imperative popover manager. Subtask counts fetched as one batched
  children resource per data load.
- Expandable subtask rows: an expand toggle in the title cell (spacer when
  the row has no children) expands a row into its children rows below it
  (`table_expansion.ts`, recursive up to `MAX_CHILD_DEPTH = 10` like React's
  `ChildRow`); children come from one keyed `/api/todos/children` batch per
  expansion set, child rows carry no selection cell (React parity), and
  depth renders as `data-depth`. Expansion is a documented hybrid over the
  native groupBy: the grid emits group headers and rows, and the controller
  splices expanded children in as row-level injections around the grouped
  items (native groupBy items host no child rows).
- Dependency-graph drilldown contract (`onShowDependencies`): the view and
  `mountTodoTable` accept `onShowDependencies?: (todo: Todo) => void`; when
  supplied, the row actions menu shows "Show dependencies" and calls it with
  the row's todo. The ordito view intentionally stops at the callback: the
  React table's drilldown keeps a `dependencyRootTodoId` and swaps the whole
  table for `TodoGraph` rooted at that todo (still passing the current
  filters/time range), with a "back to table" affordance. The grid has no
  graph rendering and no navigation state, so the host owns the drilldown:
  render the graph view (ordito port of `TodoGraph`) for the callback's todo
  and keep the table's back-to-table state itself.
- Scroll viewport auto-mount: `mountTodoTable(el, options)` mounts the view
  and wires `createScrollViewport().attach()` onto the rendered scroll
  element through a `ref` template binding (walterra/ordito#98); hosts no
  longer wire scroll by hand.
- Loading / empty / errored status text plus retry button revalidating the
  range resource; error containment for row rendering via `errorBoundary`.
- Grid rebuild on resource invalidation carries sort, page, pageSize,
  filters, column visibility and selection over.

## Parity gaps

- **Subtask creation** (`AddTodoPopover` from the row menu) not ported —
  needs the shared todo_form view.
- **Audit logging** — skipped by decision: React mutations log audit entries
  (`use_audited_todo_mutations.ts`); auditing is a server-side concern and
  the shared ordito mutations do not carry audit metadata.
- **i18n** — skipped by decision: `FormattedMessage` context/tag rendering
  not ported; context strings render as-is (ordito views render plain
  strings).
- **Island registration** — skipped by decision: the view is not registered
  as an ordito island; island registration is shell-owned wiring in
  `ordito/shell/` (not this directory).
- **Column-width persistence server side** — the client writes
  `tableColumnSizes` through the preferences endpoint, but web-api's
  `updatePreferencesSchema` must declare the field before the value round-trips
  (server-side schema change; see the caveat under Covered).
