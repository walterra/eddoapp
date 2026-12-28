/**
 * ordito assistant panel view.
 *
 * Composes the prompt transport (assistant_stream.ts), the entry model and
 * projection (assistant_entries.ts), the thread state (assistant_panel_state
 * .ts), and the chat kit from @orditojs/ui-components: messageList for
 * committed messages, composer for input, streamingIndicator with cancel,
 * toolCard for tool calls, plus the shared session status panel
 * (../chat/session_status_view) for non-running containers. Thread state
 * follows core's conversation-state recipe: the user message appends
 * optimistically, the `stream()` buffer grows the live assistant reply, and
 * message_end commits into the thread signal.
 *
 * History hydration: the panel reads the session's persisted entries from
 * the keyed thread resource (["chat","thread",id]) and projects them
 * through the same message projection as the live feed. Sessions switch
 * reactively: `sessionId` accepts a string or a signal/computed, and
 * switchSession(id) re-keys the thread resource, aborts the in-flight
 * prompt, clears the entries, and re-hydrates history.
 */

import type { Computed, Signal, TemplateResult } from '@orditojs/core';
import { computed, effect, effectScope, html, signal } from '@orditojs/core';
import type { StreamRenderer } from '@orditojs/markdown';
import { composer, messageList, streamingIndicator } from '@orditojs/ui-components';

import { createChatMarkdownRenderer } from '../../markdown_view';
import { chatThreadResource, startSessionMutation } from '../chat/chat_api';
import { createSessionStatusView } from '../chat/session_status_view';

import { historyToPanelEntries } from './assistant_entries';
import {
  createErrorSurface,
  createRenderMessage,
  isStreaming,
  toChatMessage,
} from './assistant_panel_render';
import { createPanelState, type PanelState } from './assistant_panel_state';
import { createAssistantPrompt, type AssistantPrompt } from './assistant_stream';

/** Options for {@link createAssistantPanel}. */
export interface AssistantPanelOptions {
  /**
   * Chat session the panel talks to. A signal/computed re-keys the panel
   * reactively; a string binds it statically (switch with switchSession).
   */
  readonly sessionId: string | Signal<string> | Computed<string>;
  /** Injectable fetch seam forwarded to the prompt transport. */
  readonly fetchImpl?: typeof fetch;
  /** Hydrate persisted history on mount and session switch; default true. */
  readonly hydrateHistory?: boolean;
}

/** The assistant panel handle: rendered tree plus imperative surface. */
export interface AssistantPanelView {
  /** The rendered panel tree (mount like any TemplateResult). */
  readonly result: TemplateResult;
  /** The session the panel currently targets. */
  readonly currentSessionId: Computed<string>;
  /** Send a prompt through the composer pipeline. */
  send(text: string): Promise<void>;
  /** Switch sessions: abort the in-flight prompt, re-key, re-hydrate. */
  switchSession(sessionId: string): void;
  /** Cancel the in-flight request and drop partial live text. */
  cancel(): Promise<void>;
  /** Tear everything down. Idempotent. */
  dispose(): void;
}

/** A chat-kit component handle: rendered result plus teardown. */
interface ChatKitHandle {
  result: TemplateResult;
  dispose(): void;
}

/* --- live reply ----------------------------------------------------------- */

/** The live (not yet committed) assistant reply surface. */
interface LiveReply {
  hidden: Computed<string | undefined>;
  renderer: StreamRenderer;
}

/**
 * Tracks the live tail of the stream: text beyond the committed offset,
 * rendered through the stream markdown renderer. The offset advance goes
 * through a tick effect so the kernel's batched chunk flush (queued before
 * this effect) has landed before the length is read — a direct read races
 * the flush by one microtask.
 *
 * Workaround for walterra/ordito#97: stream() is append-only, so committed
 * message_end events advance the offset instead of resetting a buffer.
 *
 * @param prompt the prompt transport whose stream feeds the reply
 * @param commitTick tick signal advanced on commit/cancel
 * @return the live reply surface
 */
function createLiveReply(prompt: AssistantPrompt, commitTick: Signal<number>): LiveReply {
  const offset = signal(0);
  const text = computed(() => prompt.stream.text().slice(offset()));
  const hidden = computed(() => (text() === '' ? 'true' : undefined));
  const renderer = createChatMarkdownRenderer();

  effect(() => {
    const current = text();
    if (current !== '') renderer.update(current);
  });
  effect(() => {
    commitTick();
    offset.set(prompt.stream.text.peek().length);
  });

  return { hidden, renderer };
}

/* --- send / session source ------------------------------------------------ */

/** Reads the session id from a static string or a signal/computed source. */
function readSessionId(source: string | Signal<string> | Computed<string>): string {
  return typeof source === 'string' ? source : source();
}

/**
 * The send action: optimistic user append, transport send, and failure
 * projection when the stream errors.
 *
 * @param prompt the prompt transport
 * @param state thread state to append and annotate
 * @param currentSessionId source of the session to send to
 * @param nextId entry-id source for the optimistic user message
 * @return the send action
 */
function createSendAction(
  prompt: AssistantPrompt,
  state: PanelState,
  currentSessionId: () => string,
  nextId: () => string,
): (text: string) => Promise<void> {
  return async (text) => {
    state.entries.update((previous) => [
      ...previous,
      { kind: 'user', id: nextId(), content: text },
    ]);
    state.failure.set(null);
    await prompt.send(currentSessionId(), text);
    if (prompt.stream.status() === 'errored') {
      const error = prompt.stream.error();
      state.failure.set(error instanceof Error ? error.message : 'prompt failed');
    }
  };
}

/* --- hydration / status / kits --------------------------------------------- */

/**
 * Wires history hydration: refetches the keyed thread resource for the
 * current session and projects its persisted entries once per session.
 *
 * @param currentSessionId the reactive session id
 * @param state the panel state to hydrate
 * @param enabled false disables hydration (hydrateHistory option)
 * @return the hydration bookkeeping (per-session marker)
 */
function createHistoryHydration(
  currentSessionId: Computed<string>,
  state: PanelState,
  enabled: boolean,
): { hydrated: Signal<string | null> } {
  const hydrated = signal<string | null>(null);

  effect(() => {
    void chatThreadResource(currentSessionId()).refresh();
  });

  effect(() => {
    const id = currentSessionId();
    const data = chatThreadResource(id)().data;
    if (!enabled || data === undefined || hydrated() === id) return;
    hydrated.set(id);
    state.entries.set(historyToPanelEntries(data.entries));
    state.failure.set(null);
    state.commit();
  });

  return { hydrated };
}

/**
 * Builds the container status surface: the not-running panel bound to the
 * current session's thread resource, plus its start mutation state.
 *
 * @param currentSessionId the reactive session id
 * @return the status view and its pending state
 */
function createStatusSurface(currentSessionId: Computed<string>): {
  view: ReturnType<typeof createSessionStatusView>;
  starting: Computed<boolean>;
} {
  const startMutation = startSessionMutation();
  const view = createSessionStatusView({
    threadResource: () => chatThreadResource(currentSessionId()),
    onStart: () => {
      void startMutation
        .run(currentSessionId())
        .then(() => chatThreadResource(currentSessionId()).refresh());
    },
    starting: computed(() => startMutation.pending()),
  });
  return { view, starting: computed(() => startMutation.pending()) };
}

/** The messageList/composer/indicator/error kit bundle. */
interface PanelKits {
  list: ReturnType<typeof messageList>;
  indicator: ReturnType<typeof streamingIndicator>;
  box: ReturnType<typeof composer>;
  error: ReturnType<typeof createErrorSurface>;
  handles: ChatKitHandle[];
}

/** Builds the chat kit components over the panel state. */
function createKits(
  prompt: AssistantPrompt,
  state: PanelState,
  send: (text: string) => Promise<void>,
  cancel: () => Promise<void>,
): PanelKits {
  const list = messageList({
    messages: computed(() => state.entries().map(toChatMessage)),
    render: createRenderMessage(state.entries),
  });
  const indicator = streamingIndicator({
    stream: prompt.stream,
    onCancel: () => void cancel(),
  });
  const box = composer({
    onSend: (text) => send(text),
    pending: computed(() => isStreaming(prompt.stream.status())),
  });
  return {
    list,
    indicator,
    box,
    error: createErrorSurface(state.failure),
    handles: [list, indicator, box],
  };
}

/* --- view ------------------------------------------------------------------ */

/** Reactive session source: static/computed input plus an imperative override. */
function createSessionSource(initial: string | Signal<string> | Computed<string>): {
  current: Computed<string>;
  peek: () => string;
  set: (sessionId: string) => void;
} {
  const override = signal<string | undefined>(undefined);
  const current = computed(() => override() ?? readSessionId(initial));
  return { current, peek: () => current(), set: (sessionId) => override.set(sessionId) };
}

/** The imperative cancel and session-switch actions. */
function createSessionActions(
  prompt: AssistantPrompt,
  state: PanelState,
  hydrated: Signal<string | null>,
  source: ReturnType<typeof createSessionSource>,
): { cancel(): Promise<void>; switchSession(sessionId: string): void } {
  return {
    cancel: async () => {
      state.commit();
      await prompt.cancel(source.peek());
    },
    switchSession: (sessionId: string) => {
      const previous = source.peek();
      if (sessionId === previous) return;
      void prompt.cancel(previous);
      state.reset();
      hydrated.set(null);
      source.set(sessionId);
    },
  };
}

/**
 * Creates the assistant panel for one chat session.
 *
 * @param options session id (static or reactive), fetch seam, hydration flag
 * @return panel handle with the rendered tree and send/switch/cancel/dispose
 */
export function createAssistantPanel(options: AssistantPanelOptions): AssistantPanelView {
  const scope = effectScope();
  let panel!: AssistantPanelView;

  scope.run(() => {
    let sequence = 0;
    const nextId = (): string => `panel-${(sequence += 1)}`;
    const source = createSessionSource(options.sessionId);
    const currentSessionId = source.current;
    const state = createPanelState(nextId);
    const prompt = createAssistantPrompt({
      fetchImpl: options.fetchImpl,
      onEvent: state.handleEvent,
    });
    const live = createLiveReply(prompt, state.commitTick);
    const history = createHistoryHydration(
      currentSessionId,
      state,
      options.hydrateHistory !== false,
    );
    const status = createStatusSurface(currentSessionId);
    const send = createSendAction(prompt, state, source.peek, nextId);
    const actions = createSessionActions(prompt, state, history.hydrated, source);
    const kits = createKits(prompt, state, send, actions.cancel);

    const root = html`<aside class="oc-assistant" aria-label="Assistant">
      ${status.view.result}
      <div class="oc-assistant__messages">${kits.list.result}</div>
      <div class="oc-assistant__live" hidden="${live.hidden}">${live.renderer.result}</div>
      <p class="oc-assistant__error" role="alert" hidden="${kits.error.hidden}">
        ${kits.error.label}
      </p>
      ${kits.indicator.result}${kits.box.result}
    </aside>`;

    function dispose(): void {
      status.view.dispose();
      for (const handle of kits.handles) handle.dispose();
      live.renderer.dispose();
      prompt.dispose();
      scope.dispose();
    }

    panel = {
      result: root,
      currentSessionId,
      send,
      switchSession: actions.switchSession,
      cancel: actions.cancel,
      dispose,
    };
  });

  return panel;
}
