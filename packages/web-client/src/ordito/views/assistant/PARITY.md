# Assistant panel — React → ordito parity notes

Port of eddo's chat assistant UI (`packages/web-client/src/components/assistant/`
and `packages/web-client/src/components/chat/` runtime) to ordito primitives.

## What was ported

| React source                                         | ordito replacement                                                                                                                         |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `use_chat_api.ts` `streamPrompt` (manual SSE reader) | `assistant_stream.ts`: core `stream()` + `createSSEParser` transform; text deltas accumulate into `stream.text()`                          |
| `use_chat_api.ts` `useSendPrompt` state machine      | core `stream()` status channel (`idle → pending → streaming → done \| errored`)                                                            |
| `chat_runtime_provider.tsx` event handling           | `assistant_panel_view.ts` `createPanelState`: `message_end` commits assistant/toolResult messages, `error` events raise the failure notice |
| assistant-ui `Thread` + message rendering            | chat kit `messageList` with committed entries reconciled by id                                                                             |
| assistant-ui composer                                | chat kit `composer` (Enter sends, pending disables)                                                                                        |
| "running" spinner / stop button                      | chat kit `streamingIndicator` with Cancel (aborts locally + `POST .../abort`, mirroring `useSendPrompt.abort`)                             |
| `tool_renderers.tsx` (assistant-ui tool UI)          | chat kit `toolCard` per `toolCall` content block, resolved by the matching `toolResult` message                                            |
| streaming markdown                                   | `createChatMarkdownRenderer()` for the live tail; `markdownView()` for committed messages                                                  |

Thread state follows core's conversation-state recipe (`@orditojs/core`
`src/stream/stream.ts` module docs): optimistic user append, keyed commit
writes into a thread signal, `stream()` growing the live reply.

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

## Gaps vs the React implementation

- **Session management**: no session list/create/delete UI; the panel targets
  one `sessionId`. React's `chat_sidebar`/`chat_page` own that flow via
  react-query. ordito sessions would be a keyed `resource()` list per the
  recipe — not built here.
- **History hydration**: the panel starts empty. React loads persisted
  entries via `GET /sessions/:id` (`useChatSession`). Porting it means a
  keyed thread resource + pagination (`resourceKey('chat','thread',id,'page',n)`);
  left out of scope.
- **No SSE reconnect / Last-Event-ID**: the prompt feed is a single POST
  stream; a dropped connection ends the reply. React behaves the same.
- **Container lifecycle**: start/stop/setup-logs headers from `chat_thread.tsx`
  are not ported (the panel assumes a running session).
- **Reasoning/thinking blocks, images, attachments**: rendered by React via
  assistant-ui; the ordito panel renders text and tool cards only.
- **`message_start` user echo**: skipped deliberately — the user message is
  appended optimistically at send time (recipe step 3), so the echo would
  duplicate it.
- **Tool card timing**: cards appear when the assistant `message_end`
  arrives (same as React's converter); there is no live per-tool progress
  because the container emits tool state inside message events, not as
  standalone tool events.
- **Copy buttons / markdown raw toggle**: absent (React gets these from
  assistant-ui defaults).
- **Multi-prompt offset**: `stream()` is append-only, so the panel tracks a
  committed-offset to slice the live tail; aborted partial text is hidden
  (matching React's `handleCancel`) but remains in the buffer.
- **The `/api/assistant` sidebar** (durable projection assistant with
  `assistant_state.ts`/`assistant_sse.ts`) is a different surface — history
  invalidations, not token streaming — and is not ported here.

## Known ordito friction

- `ChatKitHandle` and `ToolStatus` are not exported from
  `@orditojs/ui-components`' barrel; the view mirrors both types locally.
- `messageList.render` returning a TemplateResult inserts its bare children
  (no role wrapper), so assistant renders are wrapped in the
  `oc-chat__msg--assistant` div the kit would produce.
- No upstream issue filed: all friction points behaved as documented.
