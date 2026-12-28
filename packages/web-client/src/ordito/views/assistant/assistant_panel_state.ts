/**
 * Assistant panel thread state.
 *
 * Holds the committed entries and the failure notice, and projects prompt
 * SSE events into entries (message_end commits, error raises the notice).
 * The live-tail boundary lives in the stream itself (core #97 segmentation):
 * the panel calls `stream.mark()` on message_end and `stream.discard()` on
 * cancel — no committed-offset bookkeeping here.
 */

import type { Signal } from '@orditojs/core';
import { signal } from '@orditojs/core';

import { projectMessageEnd, type PanelEntry } from './assistant_entries';
import type { AssistantPromptEvent } from './assistant_stream';

/** Committed thread presentation state and SSE-event projection. */
export interface PanelState {
  entries: Signal<readonly PanelEntry[]>;
  failure: Signal<string | null>;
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

  function handleEvent(event: AssistantPromptEvent): void {
    switch (event.type) {
      case 'message_end':
        entries.update((previous) => projectMessageEnd(previous, event.message, nextId));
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
    reset: () => {
      entries.set([]);
      failure.set(null);
    },
    handleEvent,
  };
}
