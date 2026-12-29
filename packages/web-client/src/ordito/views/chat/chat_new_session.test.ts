/**
 * Tests for the instant new-session action factory.
 */
import { describe, expect, it, vi } from 'vitest';

import { createInstantNewSession } from './chat_new_session';

vi.mock('./chat_api', () => ({
  createSessionMutation: () => ({
    run: vi.fn(async () => ({ _id: 'session-9' })),
  }),
}));

describe('createInstantNewSession', () => {
  it('creates a session and reports its id', async () => {
    const onCreated = vi.fn();
    const action = createInstantNewSession(onCreated);
    action();
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith('session-9'));
  });
});
