/**
 * Tests for the durable sidebar mount bridge and chrome: closed by default,
 * docked layout, dismiss via Escape and the close control, focus restoration,
 * session lifecycle (start on open, stop on close), reset on account change,
 * and full teardown.
 */

import { settle } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAuthState, type AuthState } from '../auth/auth_state';

import { mountDurableSidebar } from './durable_sidebar';
import { durableSidebar } from './durable_sidebar_state';
import {
  fakeSession,
  fakeSessionFactory,
  snapshotFixture,
  validJwt,
  type FakeSession,
} from './durable_sidebar_test_helpers';

vi.mock('../../../telemetry', () => ({
  setTelemetryUser: vi.fn(),
  clearTelemetryUser: vi.fn(),
}));

interface Mounted {
  readonly host: HTMLElement;
  readonly auth: AuthState;
  readonly fake: FakeSession;
  readonly calls: unknown[];
  dispose(): void;
}

/** Mounts the bridge into a fresh host with an isolated auth instance. */
function mountSidebar(): Mounted {
  const fake = fakeSession(snapshotFixture());
  const factory = fakeSessionFactory(fake);
  const auth = createAuthState();
  const host = document.createElement('div');
  document.body.append(host);
  const disposeBridge = mountDurableSidebar(host, {
    auth,
    createSession: factory.createSession as never,
  });
  return {
    host,
    auth,
    fake,
    calls: factory.calls,
    dispose: (): void => {
      disposeBridge();
      auth.dispose();
      host.remove();
    },
  };
}

let mounted: Mounted | undefined;

const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: (key: string): string | null => localStorageMock.store[key] ?? null,
  setItem: (key: string, value: string): void => {
    localStorageMock.store[key] = value;
  },
  removeItem: (key: string): void => {
    delete localStorageMock.store[key];
  },
  clear: (): void => {
    localStorageMock.store = {};
  },
  key: (): null => null,
  length: 0,
};

beforeEach(() => {
  Object.defineProperty(window, 'localStorage', { value: localStorageMock, configurable: true });
  durableSidebar.close();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (): Promise<Response> => {
      throw new Error('offline');
    }),
  );
});

afterEach(() => {
  mounted?.dispose();
  mounted = undefined;
  durableSidebar.close();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** Signs the mounted auth instance in with an unexpired token. */
function signIn(username = 'tester'): void {
  mounted?.auth.token.set({ token: validJwt(username), username, expiresIn: '1h' });
}

describe('mountDurableSidebar', () => {
  it('renders nothing while closed and starts closed by default', async () => {
    mounted = mountSidebar();
    signIn();
    await settle();
    expect(mounted.host.childElementCount).toBe(0);
    expect(mounted.fake.session.start).not.toHaveBeenCalled();
  });

  it('mounts the docked sidebar and starts the session on open', async () => {
    mounted = mountSidebar();
    signIn();
    await settle();
    durableSidebar.setOpen(true);
    await settle();
    const aside = mounted.host.querySelector('[data-testid="durable-sidebar"]');
    expect(aside).not.toBeNull();
    expect((aside as HTMLElement).id).toBe('shared-assistant-sidebar');
    expect(mounted.host.querySelector('[data-testid="durable-connection"]')?.textContent).toBe(
      'Live',
    );
    expect(mounted.fake.session.start).toHaveBeenCalled();
    expect(mounted.calls).toHaveLength(1);
    expect(mounted.calls[0]).toMatchObject({ username: 'tester' });
  });

  it('dismisses on Escape and restores focus, stopping only subscriptions', async () => {
    mounted = mountSidebar();
    const toggle = document.createElement('button');
    document.body.append(toggle);
    toggle.focus();
    signIn();
    await settle();
    durableSidebar.setOpen(true);
    await settle();
    const aside = mounted.host.querySelector('[data-testid="durable-sidebar"]') as HTMLElement;
    aside.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(durableSidebar.open.peek()).toBe(false);
    expect(mounted.host.childElementCount).toBe(0);
    expect(mounted.fake.session.stop).toHaveBeenCalled();
    expect(mounted.fake.session.cancel).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(toggle);
    toggle.remove();
  });

  it('dismisses through the close control', async () => {
    mounted = mountSidebar();
    signIn();
    await settle();
    durableSidebar.setOpen(true);
    await settle();
    const close = mounted.host.querySelector('[data-testid="durable-close"]') as HTMLElement;
    close.click();
    await settle();
    expect(durableSidebar.open.peek()).toBe(false);
    expect(mounted.host.childElementCount).toBe(0);
  });

  it('resets visibility and tears down on account change', async () => {
    mounted = mountSidebar();
    signIn('alice');
    await settle();
    durableSidebar.setOpen(true);
    await settle();
    expect(mounted.host.querySelector('[data-testid="durable-sidebar"]')).not.toBeNull();
    signIn('bob');
    await settle();
    expect(durableSidebar.open.peek()).toBe(false);
    expect(mounted.host.childElementCount).toBe(0);
    expect(mounted.fake.session.stop).toHaveBeenCalled();
  });

  it('stays closed on logout and while logged out', async () => {
    mounted = mountSidebar();
    signIn();
    await settle();
    durableSidebar.setOpen(true);
    await settle();
    mounted.auth.logout();
    await settle();
    expect(mounted.host.childElementCount).toBe(0);
    expect(durableSidebar.open.peek()).toBe(false);
    durableSidebar.setOpen(true);
    await settle();
    expect(mounted.host.childElementCount).toBe(0);
  });
});
