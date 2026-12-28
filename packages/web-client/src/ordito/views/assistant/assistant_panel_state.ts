/**
 * Assistant panel thread state.
 *
 * Holds the committed entries, the failure notice, and the committed-offset
 * tick; projects prompt SSE events into entries (message_end commits,
 * error raises the notice). Commits advance the tick so the live-tail
 * offset follows along (conversation-state recipe in core's stream docs).
 */

import type { Signal } from '@orditojs/core';
import { signal } from '@orditojs/core';

import { projectMessageEnd, type PanelEntry } from './assistant_entries';
import type { AssistantPromptEvent } from './assistant_stream';

/** Committed thread presentation state and SSE-event projection. */
export interface PanelState {
  entries: Signal<readonly PanelEntry[]>;
  failure: Signal<string | null>;
  commitTick: Signal<number>;
  /** Advances the committed offset after a commit or cancel. */
  commit: () => void;
  /** Clears entries and failure (session switch). */
  reset: () => void;
  handleEvent: (event: AssistantPromptEvent) => void;
}

/**
 * Creates the thread state: committed entries, the failure notice, and the
 * projection from prompt SSE events into entries.
 *
 * @param nextId stable entry-id source shared with the send path
 * @return thread state core
 */
export function createPanelState(nextId: () => string): PanelState {
  const entries = signal<readonly PanelEntry[]>([]);
  const failure = signal<string | null>(null);
  const commitTick = signal(0);

  function handleEvent(event: AssistantPromptEvent): void {
    switch (event.type) {
      case 'message_end':
        entries.update((previous) => projectMessageEnd(previous, event.message, nextId));
        commitTick.update((tick) => tick + 1);
        return;
      case 'error':
        failure.set(typeof event.error === 'string' ? event.error : 'assistant error');
        return;
      default:
        // message_start user echoes are skipped: the send path appends the
        // user message optimistically (conversation-state recipe, step 3).
        return;
    }
  }

  return {
    entries,
    failure,
    commitTick,
    commit: () => {
      commitTick.update((tick) => tick + 1);
    },
    reset: () => {
      entries.set([]);
      failure.set(null);
      commitTick.update((tick) => tick + 1);
    },
    handleEvent,
  };
}
