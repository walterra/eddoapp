/**
 * Instant new-session action factory shared by the chat mounts.
 *
 * Creates a session through the sessions API and reports its id so the
 * caller can select it (the instant-create flow; the React app opens a
 * NewSessionDialog with name/repository inputs instead).
 */

import { createSessionMutation } from './chat_api';

/**
 * Builds the create-then-report action.
 *
 * @param onCreated called with the created session id
 * @return the action to invoke (header +, empty-state button, list button)
 */
export function createInstantNewSession(onCreated: (sessionId: string) => void): () => void {
  const createMutation = createSessionMutation();
  return (): void => {
    void createMutation.run({}).then((session) => onCreated(session._id));
  };
}
