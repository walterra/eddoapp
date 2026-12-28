# Assistant panel — React → ordito parity notes

Port of eddo's chat assistant UI (`packages/web-client/src/components/assistant/`
and `packages/web-client/src/components/chat/` runtime) to ordito primitives.

## What was ported

| React source                                         | ordito replacement                                                                                                                                          |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `use_chat_api.ts` `streamPrompt` (manual SSE reader) | `assistant_stream.ts`: core `stream()` + `createSSEParser` transform; text deltas accumulate into `stream.text()`                                           |
| `use_chat_api.ts` `useSendPrompt` state machine      | core `stream()` status channel (`idle → pending → streaming → done \| errored`)                                                                             |
| `chat_runtime_provider.tsx` event handling           | `assistant_panel_state.ts`: `message_end` commits assistant/toolResult messages, `error` events raise the failure notice                                    |
| assistant-ui `Thread` + message rendering            | chat kit `messageList` with committed entries reconciled by id (`assistant_panel_render.ts`)                                                                |
| assistant-ui composer                                | chat kit `composer` (Enter sends, pending disables)                                                                                                         |
| "running" spinner / stop button                      | chat kit `streamingIndicator` with Cancel (aborts locally + `POST .../abort`, mirroring `useSendPrompt.abort`)                                              |
| `tool_renderers.tsx` (assistant-ui tool UI)          | chat kit `toolCard` per `toolCall` content block, resolved by the matching `toolResult` message                                                             |
| streaming markdown                                   | `createChatMarkdownRenderer()` for the live tail; `markdownView()` for committed messages                                                                   |
| `session_list.tsx` / `chat_sidebar.tsx` sessions     | `assistant_session_view.ts`: chat sidebar (`../chat/chat_sidebar_view`, keyed `["chat","sessions"]` list, new-session button) + the panel                   |
| `useChatSession` history (`GET /sessions/:id`)       | history hydration: keyed thread resource (`../chat/chat_api` `chatThreadResource`), projected through the same message projection (`historyToPanelEntries`) |
| `chat_thread.tsx` container states                   | shared `../chat/session_status_view`: state header, setup logs, error panel, Start/Retry with 500ms polling while starting                                  |

Thread state follows core's conversation-state recipe (`@orditojs/core`
`src/stream/stream.ts` module docs): optimistic user append, keyed commit
writes into a thread signal, `stream()` growing the live reply.

## Session management

- **Session list + create + delete**: `createAssistantWorkspaceView` composes
  the chat sidebar with the panel; selecting or creating a session drives
  `panel.switchSession(id)`.
- **Switching (re-keying)**: `AssistantPanelOptions.sessionId` accepts a
  string, a `Signal<string>`, or a `Computed<string>`; `switchSession(id)`
  also works imperatively. Switching aborts the in-flight prompt, clears
  entries, re-keys `["chat","thread",id]`, and re-hydrates history once per
  session (marker signal).
- **History hydration**: persisted entries project through the same
  `projectMessageEnd` as live events — user text/images, assistant
  text/thinking/images, toolCall cards, and toolResult resolution included.
  `hydrateHistory: false` disables it (status view still loads the session).

## Wire protocol (matched exactly)

`POST /api/chat/sessions/:id/prompt` responds SSE, one frame per RpcEvent:
`event: <type>` + `data: <RpcEvent JSON>` (see web-api
`chat-route-handlers.ts` `handlePrompt`). Consumed events:

- `message_update` → `assistantMessageEvent.type === 'text_delta'` appends to
  the live reply.
- `message_end` → `message` payload committed (assistant text + `toolCall`
  blocks → tool cards; `toolResult` resolves the matching card).
- `error` → failure notice.
- `agent_end` → stream completion (no separate handling needed; the SSE body
  ends after it).

## Integration contract (host requirements)

The panel is mounted by the host. The container chat mounts (see
`../chat/PARITY.md`, "Mounts") compose the chat sidebar with
`createChatThreadView`, not this panel; `createAssistantWorkspaceView`
(sidebar + panel) is not mounted anywhere yet. The React shell sidebar in
`components/assistant/` is a different surface (`/api/assistant`) owned by
the pi-durable port. Any host must provide:

1. **Session identity** — `sessionId` (string, `Signal<string>`, or
   `Computed<string>`). Session selection/creation flows come from
   `createAssistantWorkspaceView` (or the host may drive `switchSession`
   itself and render its own session list off `["chat","sessions"]`).
2. **Auth** — the JWT in `localStorage.authToken` (`{ token }`), read by
   `api/http` for every request; no token plumbing per view.
3. **Server routes** — `/api/chat/sessions` (list/create),
   `/api/chat/sessions/:id` (thread), `/prompt` (SSE), `/abort`, `/start`.
4. **Fetch seam (optional)** — `fetchImpl` overrides the transport's fetch
   (tests, proxies); hydration and mutations always use the global fetch.
5. **Cache prefix** — resources live under the `["chat"]` key prefix; hosts
   running the changes bridge should pass that prefix so server invalidations
   hit session/thread caches (30s SWR window applies).

## Gaps vs the React implementation

- **No SSE reconnect / Last-Event-ID**: the prompt feed is a single POST
  stream; a dropped connection ends the reply. React behaves the same.
- **Reasoning/thinking**: thinking blocks render as collapsed `<details>`
  from `message_end` payloads (React gets live reasoning from
  assistant-ui + a preference toggle); no thinking-delta streaming, no
  reasoning-preference toggle.
- **Attachments**: images carried as content blocks render (both the
  persisted `source` shape and pi-coding-agent's `data`/`mimeType` shape);
  the separate `UserMessage.attachments` field (file attachments with
  extracted text) is not ported.
- **`message_start` user echo**: skipped deliberately — the user message is
  appended optimistically at send time (recipe step 3), so the echo would
  duplicate it.
- **Tool card timing**: cards appear when the assistant `message_end`
  arrives (same as React's converter); there is no live per-tool progress
  because the container emits tool state inside message events, not as
  standalone tool events.
- **Copy buttons / markdown raw toggle**: absent (React gets these from
  assistant-ui defaults).
- **Multi-prompt messages**: live tail = core's `stream.tail()` (#97
  segmentation). The panel `mark()`s on `message_end` (empty tails commit
  nothing, so tool-call boundaries leave the tail untouched); the transport
  `discard()`s on cancel and after history hydration, so aborted partial text
  is hidden (matching React's `handleCancel`) but remains in `text`. The
  transform dispatches events in a microtask after the chunk's text is
  queued, so `mark()` never sees a half-flushed buffer.
- **New-session dialog options**: repository/parent-session fields from
  `NewSessionDialog` are not ported; the sidebar creates bare sessions
  (`createSessionMutation` accepts the full `CreateChatSessionRequest`).
- **The `/api/assistant` sidebar** (durable projection assistant with
  `assistant_state.ts`/`assistant_sse.ts`) is a different surface — history
  invalidations, not token streaming — and is not ported here.

## Kit adoption notes

- **Parts model (#115)**: committed entries project onto `ChatMessage.parts`
  (`toChatMessage` in `assistant_panel_render.ts`): thinking, images,
  assistant text, and tool parts (call + resolved result payload; status is
  derived from the payload). The custom `render` hook survives the kit's
  default parts renderer because that renderer inserts text parts as plain
  text — assistant text needs markdown. `renderTool` is therefore unused
  (only the default render consults it).
- **Virtualization (#65)**: `AssistantPanelOptions.virtual` opts the
  committed list into windowed rendering; omit `estimateSize` for the
  default estimator (`../chat/message_estimate`). The live tail renders
  outside the list, so windowing never touches it.
- **Exported kit types**: `ChatKitHandle` and `ToolStatus` come from the
  `@orditojs/ui-components` barrel; no local mirrors remain.

## Known ordito friction

- `messageList.render` returning a TemplateResult inserts its bare children
  (no role wrapper), so renders are wrapped in the `oc-chat__msg--{role}`
  div the kit would produce.
- `html` templates reject partial attribute interpolation (only whole-attribute
  or whole-text interpolation); class building goes through `cx()`.
