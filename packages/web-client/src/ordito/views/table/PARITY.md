# Table view — parity notes

The ordito port of eddo's React table view (`src/components/todo_table*.tsx`,
`todo_table_data.ts`) lives in this directory:

| React original                              | Ordito port                                                   |
| ------------------------------------------- | ------------------------------------------------------------- |
| TanStack Table + `useTableData`             | `table_grid.ts` (`createGrid` + `createTodoTableController`)  |
| `todo_table_columns.tsx`                    | `table_columns.ts` (pure defs + `cellText`)                   |
| `todo_table.tsx` / `todo_table_content.tsx` | `table_view.ts` (`todoTableView`, `mountTodoTable`)           |
| react-query + `/api/changes` refetch        | keyed resources + changes-bridge invalidation                 |
| (no virtualization by default)              | `virtualKeyed` over the grid's windowed source                |
| `todo_table_context_group.tsx`              | `table_grouping.ts` (group headers + durations)               |
| `todo_table_columns.tsx` StatusCell         | `row_actions.ts` (completion toggle + copy-ID)                |
| `todo_table_row_actions_menu.tsx`           | `row_actions.ts` (`rowActionsMenu` on ui-components dropdown) |
| `todo_table_title_cell.tsx` / DueDateCell   | `editable_cells.ts` (inline title/due editing)                |
| `tags_popover.tsx` / `subtasks_popover.tsx` | `popovers.ts` (anchored ui-components popover)                |
| `use_parent_child.ts`                       | `children.ts` (keyed `/api/todos/children` resource)          |
| `use_active_timer.ts`                       | `table_grid.ts` (`tick` signal) + `table_cells.ts`            |
| `use_view_preferences.ts`                   | `table_preferences.ts` (GET profile / PUT preferences)        |

## Covered

- Columns: status (completion toggle + copy-ID), id, title, context,
  subtasks (count), tags, due, completed, active (live duration), actions.
- Sort: header click cycles none → asc → desc → none, stable across selection.
- Per-column filters as plain signals (`grid.filters[columnId]`).
- Multi-selection: per-row checkboxes, select-all header toggle, bulk
  toolbar (complete / delete with confirmation / clear).
- Selection persists across grid rebuilds, keyed by todo id
  (`selectedTodoIds` / `rowIdsForTodoIds` in `table_grid.ts`).
- Pagination: page controls (prev/next, "Page X of Y", page-size select)
  bound to the grid signals; the windowed source applies the page window.
- Column configuration persistence: the gear popover toggles visibility and
  persists through PUT /api/users/preferences (`tableColumns`); the stored
  list is restored on startup (GET /api/users/profile).
- Context grouping: rows grouped by context with group headers and
  per-context durations (`table_grouping.ts`), sections sorted
  alphabetically, rows in grid order within a section.
- Row actions: completion toggle, copy-ID (clipboard with fallback),
  start/stop time tracking, delete with confirmation modal; "Edit todo"
  menu item when the host supplies `onEdit`.
- Editable cells: inline title/due editing (double-click, Enter/blur saves
  through `updateTodoMutation`, Escape cancels, empty/unchanged writes
  skipped).
- Live ticking duration: the active column formats `getActiveDuration` and
  re-renders each second while any todo tracks time (`tick` signal);
  non-tracking todos render a static duration or `0m`.
- Popovers: tags and subtasks popovers per row; subtask counts fetched as
  one batched children resource per data load.
- Scroll viewport auto-mount: `mountTodoTable(el, options)` mounts the view
  and wires `createScrollViewport().attach()` onto the rendered scroll
  element; hosts no longer wire scroll by hand.
- Loading / empty / errored status text plus retry button revalidating the
  range resource; error containment for row rendering via `errorBoundary`.
- Grid rebuild on resource invalidation carries sort, page, pageSize,
  filters, column visibility and selection over.

## Parity gaps

- **Dependency-graph drilldown** (`TodoGraph`, `onShowDependencies`) not
  ported — the graph view lives outside this directory.
- **Subtask creation** (`AddTodoPopover` from the row menu) not ported —
  needs the shared todo_form view.
- **Expandable subtask rows** (`ExpandableRows`, per-group expansion) not
  ported; subtasks are listed in the popover instead.
- **Scheduled-time editing** inside the title cell (React TitleCell also
  edits `scheduledTime`/`scheduledTimeZone`) not ported.
- **Bulk due date** (`BulkDueDatePopover` on the due header) not ported.
- **Repeat / link / description columns** omitted (grid columns are a fixed
  set; the React table's column list is user-configurable).
- **Column widths** not persisted — the React app stores column sizes; the
  ordito grid exposes no size state, so only the column set persists.
- **Audit logging** — React mutations log audit entries
  (`use_audited_todo_mutations.ts`); the shared ordito mutations do not.
- **i18n** — `FormattedMessage` context/tag rendering not ported; context
  strings render as-is.
- **Island registration** — the view is not registered as an ordito island;
  shell wiring lives in `ordito/shell/` (not this directory).
