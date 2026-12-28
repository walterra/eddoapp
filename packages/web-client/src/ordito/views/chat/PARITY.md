# Chat views — port parity notes

ordito port of eddo's React chat page (`src/components/chat/chat_page.tsx`,
`chat_thread.tsx`, `chat_sidebar.tsx`, `session_list.tsx`, backed by
`src/hooks/use_chat_api.ts`).

## What is ported

- **Sessions** — keyed resource `["chat","sessions"]` (`chatSessionsResource`),
  sorted newest first; sidebar view (`chat_sidebar_view.ts`) lists them with
  select/delete actions and a new-session button.
- **Threads** — keyed resource `["chat","thread",id]` (`chatThreadResource`)
  holds `{session, entries}`; the thread view renders them through the kit's
  `messageList` with markdown-rendered assistant messages
  (`markdownView` from `../markdown_view`).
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
- **Session lifecycle** — start/stop/delete/create mutations; a minimal
  "session is <state> / Start session" panel replaces the full setup UI when
  the container is not running.
- **Live updates** — chat keys live under the `["chat"]` prefix; callers of
  `startChangesBridge` can pass that prefix, and mutations revalidate
  explicitly.

## Gaps vs the React implementation

- **Setup progress UI** — no setup-log panel, per-state icons, or the
  500ms polling refetch while starting; the panel shows only the container
  state and a start button.
- **Tool call rendering** — assistant messages collapse to their text blocks;
  tool calls, tool results, thinking blocks, and images are not rendered
  (the React app has dedicated renderers plus assistant-ui).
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
  splits messages on `message_end`. Splitting requires per-message buffers,
  which the append-only `stream()` primitive does not provide.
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
