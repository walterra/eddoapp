# Add-todo form: parity notes

Port of the React add-todo popover (`src/components/add_todo_popover_form.ts`,
`add_todo_popover_fields.tsx`, `add_todo_popover_state.ts`) to ordito's
`createForm` + `@orditojs/ui-components`.

## What was ported

- Title (required), context, due date (YYYY-MM-DD), description, tags, repeat
  days — bound to `createForm` fields; ranked per-path error channel
  (client > async > server) rendered by `field()`.
- Tags as `array(string)`: chip list with per-chip remove, Enter-to-add entry,
  trim + dedupe in the boundary parser.
- Submit posts the closed alpha4 body to POST /api/todos; server `_id`/`_rev`
  stay out (the server rejects them).
- `HH:mm ` scheduled-time prefix extraction from the title
  (`extractScheduledTimeFromTitle`), mirroring the legacy form.
- Defaults: empty context falls back to `CONTEXT_DEFAULT`, empty due falls
  back to today, absent repeat maps to `null`.
- Dirty tracking per field and per form (version-stamped by the form layer).
- Server field errors through `FormApi.applyServerErrors`, mapped from the
  API's `details` (code/path/message) into dotted paths (`tags.0`).
- Boundary parser (`parseTodoForm`) wired as `createForm`'s `parse` hook:
  gates `setValues` and runs as the create mutation's pre-check.

## Gaps vs the React form

- Attachment upload and image paste: not ported (attachments API integration
  is a separate slice).
- Popover positioning, outside-click and Escape dismissal
  (`usePopoverDismiss`): not ported; the view renders as a plain form. Wire it
  into `@orditojs/ui-components` `popover()` when the trigger lands.
- Link field and parent-id field (subtasks): not ported; the body sends
  `link: null`, `parentId: null`.
- The "More options" collapse: dropped; all fields render inline.
- Tag suggestions from `tagsResource()` and the tag chip UI of `TagInput`:
  not wired; the entry input is free text.
- Auto-focus on the title input: `field()` does not forward autofocus.
- Due-date calendar input: the form layer's field binding is string-typed, so
  due is a free-text YYYY-MM-DD input with validation.
- Repeat is collected as a text input (`field()`'s two-way binding writes
  strings) and refined/converted in the schema layer.
- User timezone from `useUserTimeZone`: defaults use the system timezone
  (`getSystemTimeZone`) until a settings resource exists.
- Audited creation (`useAuditedCreateTodoMutation`) and audit-log entries:
  not ported.
- Success keeps the form open and resets it to blank defaults; the React
  popover closed and re-seeded. No optimistic cache insert: the server
  generates `_id`, so the created document cannot be faked in cached ranges;
  the changes bridge refreshes the lists instead.

## Deviations

- The POST runs through a local fetch wrapper in `todo_form_api.ts` instead of
  `apiRequest`: `ApiError` keeps only the message string and drops the
  response body, while per-field server errors need the `details` the API
  attaches to 400 responses. Auth (`getAuthToken`) follows the same pattern.
- The tags schema works around ordito issue walterra/ordito#73
  (`array().optional()` loses the array brand in `createForm`, and a required
  array can never validate because empty arrays collect as `undefined`):
  the schema clones the array brand while tolerating `undefined`.
