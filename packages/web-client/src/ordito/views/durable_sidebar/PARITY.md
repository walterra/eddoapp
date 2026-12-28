# Durable assistant sidebar: parity notes

Port of the shared assistant sidebar (the former React assistant cluster,
concept "b" from the old chat-UI library) to ordito. The API
contract is unchanged: the view speaks `/api/assistant` (conversation
projection, `/messages`, `/requests`, cancel, SSE stream with history
invalidations and durable status snapshots — no token streaming). Transport,
session, history, and submission controllers are **colocated in this
directory unchanged** (ported from the former React cluster); only the
presentation layer is reimplemented here. The host (todos_view.tsx,
page_wrapper.tsx) drives the header toggle through the `durableSidebar`
singleton and mounts the view into a slot element.

## Where each contract bullet lives

### UI boundary

| Contract                                                                 | Where                                                                                                                                                   |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Separate Assistant toggle in the main header                             | `durable_sidebar_state.ts` (`durableSidebar` singleton: `open`, `toggle`); `todos_view.tsx` wires the header button and mounts the view                 |
| Visibility starts closed                                                 | `durable_sidebar_state.ts` — `createDurableSidebarVisibility()` initializes `open` to `false`                                                           |
| Resets when the authenticated account changes                            | `durable_sidebar.ts` — mount effect tears down and calls `durableSidebar.close()` on username change/logout                                             |
| Never changes activity-log or sandbox visibility                         | Module-local signal; no shared preference state is read or written                                                                                      |
| Docked sidebar, no overlay/backdrop/focus trap, capped at 480px and 45vw | `durable_sidebar.ts` — the `<aside>` carries `w-[min(480px,45vw)] min-w-0 shrink-0` and no portal/overlay                                               |
| Escape within the sidebar dismisses                                      | `durable_sidebar.ts` — `onkeydown` on the aside stops propagation and closes                                                                            |
| Close control dismisses                                                  | `durable_sidebar.ts` — header close button (`data-testid="durable-close"`)                                                                              |
| Closing restores focus to the previous control                           | `durable_sidebar.ts` — mount captures `document.activeElement` before opening and restores it on teardown                                               |
| Closing cancels read-only subscriptions, not accepted execution          | Session `stop()` (abort stream + history timers) in view dispose; `cancel` is never called by the bridge                                                |
| Reuses thread, Markdown, copy actions, composer primitives               | Kit `messageList` + `markdownView` + per-message copy button + kit `composer` in `durable_thread_view.ts` (assistant-ui primitives replaced — see gaps) |
| Server messages + optimistic user text adapter                           | `durable_thread_view.ts` — `projectThreadMessages` reconciles by exact projection ID (port of `assistantThreadMessages`)                                |
| No container lifecycle, model credentials, or reasoning blocks exposed   | The view surface exposes only projection messages and session actions                                                                                   |
| Pending notice offers **Cancel request** via the existing server owner   | `durable_status_view.ts` — `cancelAction` drives `session.cancel()` (existing cancellation path incl. unconfirmed submissions)                          |
| Sandbox Stop controls remain separate                                    | Untouched; container-chat surfaces are out of this port                                                                                                 |

### Browser session (delegated to imported controllers)

| Contract                                                                          | Where (imported, unmodified)                                                                                                                                      |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JWT in HTTP headers, never in SSE URLs                                            | `assistant_api.ts` — Authorization header only; stream query carries request IDs only, cursor via `Last-Event-ID`                                                 |
| Fresh history snapshot before opening/reconnecting the stream                     | `assistant_connection.ts` → `assistant_history_controller.ts` (`refresh` before every `stream`)                                                                   |
| Cursor-based resume, coalesced history invalidations                              | `assistant_history_controller.ts` (250ms coalescing), `assistant_connection.ts` (`run.cursor`)                                                                    |
| Older pages without replacing the live cursor                                     | `assistant_history_controller.ts` (`loadOlder` keeps `run.cursor`)                                                                                                |
| Bounded backoff honoring server Retry-After                                       | `assistant_connection.ts` (1s→15s cap, `retryAfter` floors)                                                                                                       |
| Stop auto-reconnects after authorization failure                                  | `assistant_connection.ts` (`blocked` state aborts the loop)                                                                                                       |
| Teardown cancels timers, history reads, SSE; admission has an independent timeout | `connection.stop()`, `history.stop()`, `AbortSignal.timeout(30_000)` in `assistant_api.ts`                                                                        |
| Connection state distinct from host-availability errors                           | Header label (`connecting/connected/reconnecting/blocked`) in `durable_sidebar.ts`; error notices in `durable_status_view.ts` driven by `AssistantSnapshot.error` |
| SSE provides invalidations and status snapshots, not tokens                       | `assistant_events.ts` (unchanged)                                                                                                                                 |

### Pending request recovery (delegated to imported controllers)

| Contract                                                                                                                 | Where (imported, unmodified)                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| One unresolved submission per account, UUID + projection IDs before send, persist-before-admission, storage fails closed | `assistant_pending.ts`, `assistant_actions.ts`, `assistant_state.ts`                                                                    |
| `eddo.assistant.pending.v1.<username>` records, no JWTs, logout retains records                                          | `assistant_pending.ts`                                                                                                                  |
| Retry queries durable status first; resends the same UUID only when never admitted; terminal failures never replay       | `assistant_actions.ts` (`checkStatus`), exposed via the status view's Check/Retry action                                                |
| Cancellation persists `cancelRequested`, retains UUID, offers Retry cancellation                                         | `assistant_actions.ts` (`cancel`) + `durable_status_view.ts` (`cancelAction`, `pendingLabel`)                                           |
| Completed records clear after projection appears; terminal notices dismissible                                           | `assistant_state.ts` (`history`/`clear`, `dismiss`) + status view Dismiss action                                                        |
| Optimistic text reconciles by projection ID; earlier-conversation requests stay out of the thread                        | `durable_thread_view.ts` (`projectThreadMessages`)                                                                                      |
| Stream discovers work from Telegram/other browsers; running indicator without resubmission                               | `assistant_events.ts` (`pending-requests`) + `durable_thread_view.ts` (`isAssistantRunning`) + `durable_status_view.ts` (shared notice) |
| Unsubmitted drafts live in memory only                                                                                   | Kit composer draft; disposing the view on close discards it                                                                             |

## Verification

- `NODE_OPTIONS="--localstorage-file=/tmp/vitest-ls.json" pnpm vitest:run packages/web-client/src/ordito/views/durable_sidebar` — the colocated controller and durable-sidebar tests.
- The 2 localStorage-dependent failures (`assistant_cancellation`,
  `assistant_pending`: the "fails closed when persistence unavailable" cases)
  predate this port on this machine (Node-26 localStorage quirk) and are
  unchanged here.

## Parity gaps

- **Open-state persistence**: the former React assistant hook persisted the
  open flag in the user profile (`assistantSidebarOpen`); the ordito port
  starts closed and does not persist across reloads yet.
- **Host wiring**: done — `todos_view.tsx` renders the header toggle from
  `durableSidebar.isOpen` (`useOrditoSignal`) and mounts `mountDurableSidebar`
  into a slot element; the sidebar renders nothing while closed.
- **Thread primitives**: assistant-ui's `Thread`/composer/markdown/copy
  chrome is replaced by the @orditojs/ui-components kit; the copy action is a
  per-message button (no edit/regenerate affordances, which the durable API
  does not support anyway).
- **Re-keying**: React re-creates the session on `username` or `token`
  change; the bridge re-keys on username change only (token refreshes under
  the same username keep the session until reopen).
- **Virtualization**: the message list renders on the plain path (no
  windowed `messageList` option); history is paginated by the existing
  Load earlier messages control instead.
