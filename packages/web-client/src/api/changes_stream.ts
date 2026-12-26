/**
 * Server changes stream client.
 * Opens an SSE connection to /api/changes and emits every user-database change.
 */

import { getAuthToken } from './http';

/** A single change event from the changes feed */
export interface ChangeEvent {
  /** Changed document ID */
  id: string;
  /** Revision updates for the document */
  changes: Array<{ rev: string }>;
}

/** Lifecycle handlers for the changes stream */
export interface ChangesStreamHandlers {
  /** Called for every change event */
  onChange: (event: ChangeEvent) => void;
  /** Called when the stream fails and EventSource reconnects */
  onError?: () => void;
}

/** Result of opening a changes stream */
export interface ChangesStream {
  /** Closes the connection */
  close: () => void;
}

/**
 * Opens the changes stream. EventSource reconnects automatically on drop.
 *
 * @param handlers change and error callbacks
 * @return handle with a close function
 */
export function openChangesStream(handlers: ChangesStreamHandlers): ChangesStream {
  const token = getAuthToken();
  const url = token ? `/api/changes?token=${encodeURIComponent(token)}` : '/api/changes';
  const source = new EventSource(url);

  source.onmessage = (message) => {
    try {
      handlers.onChange(JSON.parse(message.data) as ChangeEvent);
    } catch (error) {
      console.error('Failed to parse change event:', error);
    }
  };
  source.onerror = () => {
    handlers.onError?.();
  };

  return {
    close: () => source.close(),
  };
}
