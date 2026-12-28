# Chat views — port parity notes

ordito port of eddo's React chat page (`src/components/chat/chat_page.tsx`,
`chat_thread.tsx`, `chat_sidebar.tsx`, `session_list.tsx`, backed by
`src/hooks/use_chat_api.ts`).

## Mounts (live)

The React chat cluster is deleted; both chat surfaces mount the ordito views
through thin bridges in this directory:

- **Fullscreen** — `mount_chat_page.ts` `mountChatPage(slot, options)` renders
  the navigation header (back / dock / profile / logout), the session
  sidebar (`createChatSidebarView`), and the session area
  (`chat_session_area.ts`, one `createChatThreadView` per selection). The
  React host `components/page_wrapper.tsx` mounts it into a slot element when
  the `chat` view is active. The selection persists across page opens via
  `localStorage` `eddo.chat.lastSessionId` (React `ChatPage` parity).
- **Docked sidebar** — `mount_chat_sidebar.ts` `mountChatSidebar(slot,
options)` renders the 480px dock: header (session-list toggle, selected
  session title, expand, close), the collapsible session sidebar, and the
  session area. The React host `components/todos_view.tsx` mounts it while
  the dock is open; selection notifies the host, which persists
  `chatSidebarSessionId` in user preferences.
- `chat_mount_styles.ts` injects the layout CSS for the mount chrome and the
  `oc-chat-view`/`oc-chat-sidebar` classes (the kit stylesheet covers the
  messageList/composer/indicator only).

## Deleted React cluster

Deleted with the swap (commit `refactor(web-client): delete React chat
cluster replaced by ordito mounts`): `components/chat_view.tsx` and
`components/chat/`'s `chat_page.tsx`, `chat_sidebar.tsx`, `chat_thread.tsx`,
`session_list.tsx` (+test), `session_card.tsx`, `new_session_dialog.tsx`,
`delete_session_dialog.tsx`, `chat_settings_popover.tsx`,
`chat_reasoning_preference.ts`, `tool_renderers.tsx`, `index.ts`.

Kept because `components/assistant/` (owned by the pi-durable sidebar port)
still imports them: `components/chat/chat_runtime_provider.tsx`,
`components/chat/pi-message-converter.ts`, `components/chat/assistant-ui/`
(`Thread` + markdown), and `hooks/use_chat_api.ts` (the kept provider reads
its `RpcEvent` type). Delete all four once the durable sidebar swap lands;
the `@assistant-ui` dependencies go with them.

## Behavior deltas vs the deleted React cluster

- **No reasoning-preference toggle** and **no API-key warning banner**
  (the React settings popover and profile navigation banner were not ported).
- **No delete confirmation**: sidebar delete runs optimistically without a
  dialog; deleting the selected session clears the selection (the session
  area watches the sessions list).
- **No new-session dialog options**: the sidebar's new-session button creates
  a bare session (repository/parent fields were never ported).
- **No live tool progress** in history (see gaps below).
- The dock keeps React's collapsible mini session list (default hidden) and
  shows the selected session's name in the header.

## What is ported

- **Sessions** — keyed resource `["chat","sessions"]` (`chatSessionsResource`),
  sorted newest first; sidebar view (`chat_sidebar_view.ts`) lists them with
  select/delete actions and a new-session button. The sidebar self-loads
  (initial `refresh()`), so hosts mount it without extra wiring.
- **Threads** — keyed resource `["chat","thread",id]` (`chatThreadResource`)
  holds `{session, entries}`; the thread view renders them through the kit's
  `messageList` with markdown-rendered assistant messages
  (`markdownView` from `../markdown_view`). Persisted entries project onto
  the kit parts model (`entriesToChatMessages`, #115); the custom render
  hook survives the default parts renderer because it inserts text parts as
  plain text — assistant text needs markdown.
- **Message blocks** — thinking blocks project as `thinking` parts and
  render as collapsed `<details>`; image blocks (persisted `source` shape or
  pi-coding-agent `data`/`mimeType`) project as `image` parts and render as
  `<img>` next to the message text (`chat_api` extraction +
  `chat_thread_view` rendering).
- **Virtualization (#65)** — `ChatThreadViewOptions.virtual` opts the thread
  into windowed rendering (variable-height measurement, scroll anchoring,
  in-window streaming tail); omit `estimateSize` for the default estimator
  (`message_estimate.ts`). The plain path renders every message.
- **Prompt streaming** — `createPromptSession` wraps core `stream()` around
  POST `/api/chat/sessions/:id/prompt`; an SSE transform extracts
  `text_delta` payloads from `message_update` events into the append-only
  buffer and throws on the server's `error` event. The streaming tail renders
  as a `streaming-reply` message next to the kit's `streamingIndicator`.
- **Optimistic send** — `sendPromptMutation` appends the user message via an
  optimistic cache write with automatic rollback when the stream fails. On
  success the thread resource revalidates and the persisted exchange
  replaces the optimistic entry.
- **History pagination** — page resources under
  `["chat","thread",id,"page",n]` (newest page first), enumerable via
  `listResourceKeys`; `ChatThreadView.loadOlderPage()` loads the next page.
- **Session lifecycle + setup logs** — start/stop/delete/create mutations;
  `session_status_view.ts` (shared with the assistant panel) mirrors
  React's `SessionNotRunning`: state header ("Setup failed" on
  setupError/`error` state), setup-log list (↻/✓/✕ glyphs) shown while
  starting or on failure, standalone error panel, and Start/Retry that
  disables with "Starting…" while the start mutation pends. The thread
  refetches every 500ms while starting (React parity).
- **Live updates** — chat keys live under the `["chat"]` prefix; callers of
  `startChangesBridge` can pass that prefix, and mutations revalidate
  explicitly.

## Gaps vs the React implementation

- **Tool call rendering** — assistant messages carry their text, thinking,
  and images; tool calls, tool results, and bash executions are not rendered
  in history (the assistant panel's `toolCard` path covers live turns;
  React additionally has dedicated tool renderers via assistant-ui).
- **Streaming renderer** — the assistant tail re-renders through the cached
  `markdown()` path per flushed delta batch instead of
  `createChatMarkdownRenderer`'s stable-prefix stream renderer; correctness
  is unaffected, large answers cost more per delta.
- **Sidebar affordances** — no selection highlight, delete confirmation
  dialog, reasoning-preference toggle, or API-key warning banner; session
  cards rebuild on every list change instead of reconciling by key.
- **Pagination is client-side** — the server returns full history per thread;
  page resources slice it. There is no cursor/limit endpoint, and no
  scroll-up auto-loading is wired (call `loadOlderPage()` manually).
- **New-session dialog options** — repository/parent-session fields from
  `NewSessionDialog` are not ported; `createSessionMutation` accepts the full
  `CreateChatSessionRequest` when a dialog is added later.
- **Multi-message turns** — the single stream buffer accumulates every
  assistant delta of one prompt turn into one growing message; the React app
  splits messages on `message_end`. Core #97 segmentation (`mark()`/`tail()`)
  now exists, but the chat transform ignores `message_end` events, so the
  thread keeps the whole-turn tail (the assistant panel adopts segmentation
  and shows per-message tails).
- **`resourceKey` workaround** — keys are built with the local `orditoKey()`
  (walterra/ordito#66) instead of core's barrel export.
- **SWR window** — chat resources use a 30s SWR window (`CHAT_SWR_MS`);
  without it every tracked read revalidated, and in-flight GETs clobbered
  optimistic writes.

## API differences vs `use_chat_api.ts`

- Same routes and bodies (`/api/chat/sessions`, `/:id`, `/:id/prompt`,
  `/:id/start`, `/:id/stop`, `/:id/abort`); SSE `data:` lines are parsed by
  the stream transform instead of a client-side reader loop.
- `RpcEvent` is typed as `PromptRpcEvent` in `chat_prompt_stream.ts`;
  non-delta events (`message_start`, `message_end`, `agent_end`) are ignored
  by the transform — persistence happens server-side at `message_end`.
