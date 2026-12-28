# Add-todo form: parity notes

Port of the React add-todo popover (`src/components/add_todo_popover_form.ts`,
`add_todo_popover_fields.tsx`, `add_todo_popover_state.ts`) to ordito's
`createForm` + `@orditojs/ui-components`.

## Implemented

- Title (required), context, due date (YYYY-MM-DD), description, tags, repeat
  days — bound to `createForm` fields; ranked per-path error channel
  (client > async > server) rendered by `field()`.
- Link and Parent ID fields (`todo_form_schema.ts` + `todo_form_view.ts`):
  trimmed strings, `''` maps to `null` in the create body — the React form
  collects both as plain text inputs (there is no React parent _picker_ on
  the add form), so the port mirrors that. `GET /api/todos/children` is not
  needed for parity here; a future parent picker can add a keyed resource.
- Fixed parent todo (`TodoFormViewOptions.parentTodo`, subtask creation):
  its context seeds the context default, its id becomes `parentId`, and the
  Parent ID field hides — mirroring `createInitialState`/`createTodoFromState`
  with the `parentTodo` prop.
- User timezone (`TodoFormViewOptions.timeZone`): feeds the due-date default,
  the `HH:mm ` scheduled-time zone, and `parseTodoForm`/`createTodoBody`.
  Integration contract: the shell (ordito host, React `UserTimeZoneProvider`
  counterpart) passes the user's IANA timezone from the profile at view
  construction; the form falls back to `getSystemTimeZone()` otherwise.
- Popover positioning (`todo_form_popover.ts`): `openTodoFormPopover({ anchor })`
  portals the form under an anchor via `@orditojs/ui-components` `popover()`
  (`bottom-start`, collision flipping, scroll/resize repositioning — the
  React floating-ui placement).
- Outside-click and Escape dismissal (`todo_form_popover.ts`): the kit's
  `popover()` forwards `@orditojs/core`'s built-in `overlay()` dismissal
  (`dismissOnOutsideClick`/`dismissOnEscape`/`onDismiss`, shipped in 0.11.0);
  it mirrors `usePopoverDismiss`. `popover_dismiss.ts` stays for callers
  that attach listeners manually.
- Tag suggestions (`tag_entry.ts` + `tag_suggestions.ts`): fed from
  `tagsResource()` (tracked read; the first read triggers the fetch, focus
  retries after errors). Case-insensitive substring filter minus existing
  tags, capped at five, ArrowUp/ArrowDown wraparound, Enter picks the
  highlighted suggestion or the typed value, Backspace on an empty entry
  removes the last chip, Escape/blur dismiss — mirroring `TagInput`.
- Auto-focus on open: the title field carries `field()`'s forwarded
  `autofocus` attribute plus its `ref` callback focus (`TodoFormViewOptions`
  `autofocusTitle`, set by the popover; shipped in @orditojs/ui-components
  0.3.0), like the React form's `autoFocus`.
- Tags as `array(string).optional()`: chip list with per-chip remove, Enter-to-add
  entry, trim + dedupe in the boundary parser. `createForm` builds it as a real
  `ArrayFieldApi` (addItem/removeAt) since @orditojs/core 0.11.0, and empty
  arrays collect as `[]` and validate.
- Submit posts the closed alpha4 body to POST /api/todos; server `_id`/`_rev`
  stay out (the server rejects them).
- `HH:mm ` scheduled-time prefix extraction from the title
  (`extractScheduledTimeFromTitle`), mirroring the legacy form.
- Defaults: empty context falls back to the fixed parent's context (if any)
  then `CONTEXT_DEFAULT`, empty due falls back to today, absent repeat maps
  to `null`.
- Dirty tracking per field and per form (version-stamped by the form layer).
- Server field errors through `FormApi.applyServerErrors`, mapped from the
  API's `details` (code/path/message) into dotted paths (`tags.0`).
- Boundary parser (`parseTodoForm`) wired as `createForm`'s `parse` hook:
  gates `setValues` and runs as the create mutation's pre-check.

## Parity gaps

- Attachment upload and image paste: not ported. The React **add form** has
  no attachment UI — paste/upload lives in the description field of the todo
  editor (`use_image_paste.ts`), and `POST` attachments require an existing
  `todoId`, which the add form only learns after creation. The editor's
  description field is a separate migration slice.
- Due-date calendar input: React uses a plain `TextInput` (type text) with
  `validateDueDate` on submit — not a date picker or popover. The port's
  free-text YYYY-MM-DD input with per-field validation is the parity
  behavior; `due_date_popover.tsx` belongs to the edit form slice.
- The "More options" collapse: dropped; all fields render inline.
- Keyboard shortcut `n` to open the popover: trigger-level behavior owned by
  the shell that mounts the trigger, not the form.
- Audited creation (`useAuditedCreateTodoMutation`) and audit-log entries:
  server-side concern, not ported.
- Repeat is collected as a text input (`field()`'s two-way binding writes
  strings) and refined/converted in the schema layer.
- Success in the plain view keeps the form open and resets it to blank
  defaults; the popover closes after success (`openTodoFormPopover` mirrors
  React's close-on-success). No optimistic cache insert: the server
  generates `_id`, so the created document cannot be faked in cached ranges;
  the changes bridge refreshes the lists instead.

## Deviations

- The POST runs through a local fetch wrapper in `todo_form_api.ts` instead of
  `apiRequest`: `ApiError` keeps only the message string and drops the
  response body, while per-field server errors need the `details` the API
  attaches to 400 responses. Auth (`getAuthToken`) follows the same pattern.
- Suggestion filtering runs inside one computed over the entry signal plus
  the resource read; React keeps the same state in three `useState` hooks.
  Behavior is identical; the ordito version re-derives instead of storing.
- The template runtime rejects partial attribute interpolation
  (`class="oc-tag-suggestion ${highlight}"` throws), so suggestion row
  classes compose through the kit's `cls`/`cx` in a single computed.
