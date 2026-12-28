/**
 * Tests for the durable thread surface: message projection (optimistic user
 * text reconciled by exact projection ID), running/send-disabled predicates,
 * markdown rendering, copy actions, and the composer's send wiring.
 */

import { mount, signal } from '@orditojs/core';
import { userEvent } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type { AssistantSnapshot } from '../../../components/assistant/assistant_types';

import {
  fakeSession,
  messageFixture,
  pendingFixture,
  snapshotFixture,
} from './durable_sidebar_test_helpers';
import {
  createDurableThreadView,
  isAssistantRunning,
  isSendDisabled,
  projectThreadMessages,
} from './durable_thread_view';

function mounted(snapshot: AssistantSnapshot): {
  container: HTMLElement;
  dispose: () => void;
  send: Mock<(text: string) => Promise<void>>;
} {
  const fake = fakeSession(snapshot);
  const view = createDurableThreadView(fake.session, signal(snapshot));
  const container = document.createElement('div');
  document.body.append(container);
  const disposeMount = mount(view.result, container);
  return {
    container,
    dispose: (): void => {
      disposeMount();
      view.dispose();
    },
    send: fake.session.send as Mock<(text: string) => Promise<void>>,
  };
}

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn(async (): Promise<void> => undefined) },
    configurable: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('projectThreadMessages', () => {
  it('maps server messages onto thread messages', () => {
    const messages = projectThreadMessages([messageFixture()], null, 'conv-1');
    expect(messages).toEqual([{ id: 'msg-1', role: 'assistant', content: 'Hello' }]);
  });

  it('appends optimistic user text while pending', () => {
    const pending = pendingFixture();
    const messages = projectThreadMessages([messageFixture()], pending, 'conv-1');
    expect(messages).toHaveLength(2);
    expect(messages[1]).toEqual({
      id: pending.projectionIds.user,
      role: 'user',
      content: pending.text,
    });
  });

  it('drops optimistic text once its projection arrives', () => {
    const pending = pendingFixture();
    const projected = messageFixture({ _id: pending.projectionIds.user, role: 'user' });
    expect(projectThreadMessages([projected], pending, 'conv-1')).toHaveLength(1);
  });

  it('keeps earlier-conversation requests out of the active thread', () => {
    const pending = pendingFixture({ conversationId: 'conv-0' });
    expect(projectThreadMessages([messageFixture()], pending, 'conv-1')).toHaveLength(1);
  });
});

describe('running and send predicates', () => {
  it('reports running only for non-terminal work', () => {
    expect(isAssistantRunning(snapshotFixture())).toBe(false);
    expect(isAssistantRunning(snapshotFixture({ pending: pendingFixture() }))).toBe(true);
    expect(
      isAssistantRunning(
        snapshotFixture({
          pending: pendingFixture({
            receipt: {
              requestId: 'web:tester:submission-1',
              conversationId: 'conv-1',
              status: 'completed',
            },
          }),
        }),
      ),
    ).toBe(false);
    expect(
      isAssistantRunning(
        snapshotFixture({
          conversation: {
            _id: 'conv-1',
            version: 'assistant_conversation_alpha1',
            username: 'tester',
            active: true,
            createdAt: '2026-12-28T10:00:00.000Z',
            updatedAt: '2026-12-28T10:00:00.000Z',
            stats: { messageCount: 0, userMessageCount: 0, assistantMessageCount: 0 },
          },
          sharedRequests: [
            { requestId: 'telegram:1', conversationId: 'conv-1', status: 'working' },
          ],
        }),
      ),
    ).toBe(true);
  });

  it('disables sending while blocked, loading, or pending', () => {
    expect(isSendDisabled(snapshotFixture())).toBe(false);
    expect(isSendDisabled(snapshotFixture({ connection: 'blocked' }))).toBe(true);
    expect(isSendDisabled(snapshotFixture({ loading: true }))).toBe(true);
    expect(isSendDisabled(snapshotFixture({ pending: pendingFixture() }))).toBe(true);
    expect(isSendDisabled(snapshotFixture({ error: 'storage' }))).toBe(true);
    expect(isSendDisabled(snapshotFixture({ error: 'unsupported' }))).toBe(true);
  });
});

describe('durable thread view', () => {
  it('renders server messages with markdown and copy actions', () => {
    const { container, dispose } = mounted(
      snapshotFixture({ messages: [messageFixture({ content: '**bold**' })] }),
    );
    const message = container.querySelector('[data-message-id="msg-1"]');
    expect(message).not.toBeNull();
    expect(message?.innerHTML).toContain('<strong>bold</strong>');
    const copy = container.querySelector('button[aria-label="Copy message"]');
    expect(copy).not.toBeNull();
    userEvent.click(copy as HTMLElement);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('**bold**');
    dispose();
  });

  it('sends composer text through the session', async () => {
    const { container, dispose, send } = mounted(snapshotFixture());
    const textarea = container.querySelector('textarea');
    expect(textarea).not.toBeNull();
    await userEvent.type(textarea as HTMLElement, '  hello assistant  ');
    const sendButton = container.querySelector('.oc-composer__send') as HTMLElement;
    userEvent.click(sendButton);
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledWith('hello assistant');
    });
    dispose();
  });
});
