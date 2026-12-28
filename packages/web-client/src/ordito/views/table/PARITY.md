# Table view — parity notes

The ordito port of eddo's React table view (`src/components/todo_table*.tsx`,
`todo_table_data.ts`) lives in this directory:

| React original                              | Ordito port                                                  |
| ------------------------------------------- | ------------------------------------------------------------ |
| TanStack Table + `useTableData`             | `table_grid.ts` (`createGrid` + `createTodoTableController`) |
| `todo_table_columns.tsx`                    | `table_columns.ts` (pure defs + `cellText`)                  |
| `todo_table.tsx` / `todo_table_content.tsx` | `table_view.ts` (`todoTableView`)                            |
| react-query + `/api/changes` refetch        | keyed resources + changes-bridge invalidation                |
| (no virtualization by default)              | `virtualKeyed` over the grid's windowed source               |

## Covered

- Columns: id, title, context, tags, due, completed, active (running tracker flag).
- Sort: header click cycles none → asc → desc → none, stable across selection.
- Per-column filters as plain signals (`grid.filters[columnId]`).
- Multi-selection state, `selectAll`, `clearSelection` (grid level; no bulk-action UI yet).
- Pagination state (`page`, `pageSize`, `pageCount`) at grid level; windowed
  `count()`/`slice()` seam feeds `virtualKeyed`, so only visible rows materialize.
- Column visibility signals at grid level.
- Loading / empty / errored status text derived from resource status; error
  containment for row rendering via `errorBoundary`; retry button revalidates
  the range resource.
- Grid rebuild on resource invalidation carries sort, page, pageSize, filters
  and column visibility over (`transferViewState`).

## Gaps vs the React table

- **Column configuration persistence** — the React app persists selected
  columns/widths in user preferences; the grid exposes visibility signals but
  nothing persists or restores them yet.
- **Context grouping** — the React table groups rows by context with group
  headers and per-context durations; the ordito view renders a flat sorted
  grid with context as a column.
- **Dependency-graph drilldown** (`TodoGraph`, `onShowDependencies`) not ported.
- **Editable cells** (inline title/due editing) not ported; cells are read-only.
- **Row actions** — the completion toggle button, copy-ID button, and row
  actions menu are not wired; the mutations exist in `../../todo_resources.ts`
  and can be bound once the editable-cell work lands.
- **Popovers** — tags popover, subtasks popover, repeat/link/description/
  subtasks columns are omitted.
- **Time tracking display** — the live ticking duration (`useActiveTimer`,
  `getFormattedDuration`) is reduced to a boolean ● indicator in `active`.
- **Duration aggregates** — per-context and per-todo durations not computed.
- **Pagination UI** — grid state exists but no page controls are rendered.
- **Selection UI** — no checkboxes or bulk toolbar in the view yet.
- **Scroll wiring** — `createScrollViewport().attach(el)` is provided but not
  auto-mounted; hosts must wire the scroll container (tests inject a viewport).
- **Selection persistence across rebuilds** — grid row ids are source row
  indices, so selection is dropped when the resource rebuilds the grid.
- **Subtask counts** (`use_parent_child`) not ported.
