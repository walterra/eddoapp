/**
 * Tests for the durable status surface: error notices with recovery actions,
 * pending-request notices (cancel, retry, dismiss), and shared requests.
 */

import { mount, signal } from '@orditojs/core';
import { userEvent } from '@orditojs/core/testing';
import { describe, expect, it, vi } from 'vitest';

import type { AssistantSnapshot } from '../../../components/assistant/assistant_types';

import { fakeSession, pendingFixture, snapshotFixture } from './durable_sidebar_test_helpers';
import { createDurableStatusView } from './durable_status_view';

interface MountedStatus {
  readonly container: HTMLElement;
  readonly session: ReturnType<typeof fakeSession>['session'];
  dispose(): void;
}

/** Mounts the status surface for one snapshot with a fake session. */
function mounted(snapshot: AssistantSnapshot, onSignIn: () => void = vi.fn()): MountedStatus {
  const fake = fakeSession(snapshot);
  const view = createDurableStatusView({
    state: signal(snapshot),
    session: fake.session,
    onSignIn,
  });
  const container = document.createElement('div');
  document.body.append(container);
  const disposeMount = mount(view.result, container);
  return {
    container,
    session: fake.session,
    dispose: (): void => {
      disposeMount();
    },
  };
}

/** Finds a button by its visible text. */
function buttonByText(container: HTMLElement, text: string): HTMLElement | null {
  const buttons = [...container.querySelectorAll('button')];
  return buttons.find((button) => button.textContent?.includes(text)) ?? null;
}

describe('durable status view', () => {
  it('hides while no notice applies', () => {
    const { container, dispose } = mounted(snapshotFixture());
    const status = container.querySelector('[data-testid="durable-status"]');
    expect((status as HTMLElement).hidden).toBe(true);
    dispose();
  });

  it('shows the sign-in recovery for unauthorized errors', () => {
    const onSignIn = vi.fn();
    const { container, dispose } = mounted(snapshotFixture({ error: 'unauthorized' }), onSignIn);
    expect(container.textContent).toContain('Sign in again to use the assistant.');
    userEvent.click(buttonByText(container, 'Sign in') as HTMLElement);
    expect(onSignIn).toHaveBeenCalled();
    dispose();
  });

  it('refreshes history for other error codes', () => {
    const { container, session, dispose } = mounted(snapshotFixture({ error: 'network' }));
    expect(container.textContent).toContain('Connection interrupted.');
    userEvent.click(buttonByText(container, 'Refresh') as HTMLElement);
    expect(session.refresh).toHaveBeenCalled();
    dispose();
  });

  it('offers cancel and retry while a request is unconfirmed', () => {
    const { container, session, dispose } = mounted(snapshotFixture({ pending: pendingFixture() }));
    expect(container.textContent).toContain('Awaiting confirmation');
    userEvent.click(buttonByText(container, 'Cancel request') as HTMLElement);
    expect(session.cancel).toHaveBeenCalled();
    userEvent.click(buttonByText(container, 'Check / retry same request') as HTMLElement);
    expect(session.retry).toHaveBeenCalled();
    dispose();
  });

  it('switches to retry cancellation once cancellation was requested', () => {
    const snapshot = snapshotFixture({ pending: pendingFixture({ cancelRequested: true }) });
    const { container, dispose } = mounted(snapshot);
    expect(container.textContent).toContain('Cancellation pending');
    expect(container.textContent).toContain('Retry cancellation to confirm it.');
    expect(buttonByText(container, 'Check / retry same request')).toBeNull();
    expect(buttonByText(container, 'Retry cancellation')).not.toBeNull();
    dispose();
  });

  it('dismisses terminal notices', () => {
    const snapshot = snapshotFixture({
      pending: pendingFixture({
        receipt: {
          requestId: 'web:tester:submission-1',
          conversationId: 'conv-1',
          status: 'failed',
        },
      }),
    });
    const { container, session, dispose } = mounted(snapshot);
    expect(container.textContent).toContain('Request failed');
    expect(container.textContent).toContain('Review task state before repeating mutations.');
    userEvent.click(buttonByText(container, 'Dismiss notice') as HTMLElement);
    expect(session.dismiss).toHaveBeenCalled();
    dispose();
  });

  it('summarizes shared requests from other browsers and conversations', () => {
    const snapshot = snapshotFixture({
      sharedRequests: [
        { requestId: 'telegram:1', conversationId: 'conv-0', status: 'working' },
        { requestId: 'telegram:2', conversationId: 'conv-1', status: 'delivering' },
      ],
      sharedHasMore: true,
    });
    const { container, dispose } = mounted(snapshot);
    expect(container.textContent).toContain('2 shared requests in progress.');
    expect(container.textContent).toContain('Working · Preparing reply');
    expect(container.textContent).toContain('2 in an earlier conversation.');
    expect(container.textContent).toContain('Checking additional shared work…');
    dispose();
  });
});
