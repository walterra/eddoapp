/**
 * Tests for the app shell mount: the todos layout with its header, filter
 * bar, content container, and sidebar slots; profile/chat view switching;
 * preference hydration (chat dock, audit sidebar); and full teardown.
 * Heavy child mounts are mocked so the test exercises the shell wiring.
 */
import { settle, userEvent } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { auditSidebar } from '../audit/audit_sidebar_state';
import { appShellView } from './app_shell_view';
import { shellState } from './shell_state';

const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: vi.fn((key: string) => localStorageMock.store[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageMock.store[key] = value;
  }),
  removeItem: vi.fn((key: string) => {
    delete localStorageMock.store[key];
  }),
  clear: vi.fn(() => {
    localStorageMock.store = {};
  }),
  key: vi.fn(() => null),
  length: 0,
};

const mocks = vi.hoisted(() => {
  /** No-op disposer the fake mounts return. */
  const noop = (): (() => void) => () => undefined;
  return {
    disposeAudit: vi.fn(noop),
    disposeChatDock: vi.fn(noop),
    disposeChatPage: vi.fn(noop),
    disposeContent: vi.fn(noop),
    disposeDurable: vi.fn(noop),
    disposeFilterBar: vi.fn(noop),
    disposeFlyout: vi.fn(noop),
    disposeProfile: vi.fn(noop),
    mountAudit: vi.fn(noop),
    mountChatDock: vi.fn(noop),
    mountChatPage: vi.fn(noop),
    mountContent: vi.fn(noop),
    mountDurable: vi.fn(noop),
    mountFilterBar: vi.fn(noop),
    mountFlyout: vi.fn(noop),
    mountProfile: vi.fn(noop),
    profileResource: vi.fn(),
    runtimeDispose: vi.fn(),
  };
});

vi.mock('../filter_bar/filter_bar_view', () => ({
  mountFilterBar: (...args: unknown[]): unknown => {
    const slot = args[0] as HTMLElement;
    const el = marker('filter-bar');
    slot.append(el);
    return (): void => {
      el.remove();
      mocks.disposeFilterBar();
    };
  },
}));
vi.mock('./content_container', () => ({
  mountContentContainer: (...args: unknown[]): unknown => {
    const slot = args[0] as HTMLElement;
    const el = marker('content');
    slot.append(el);
    return (): void => {
      el.remove();
      mocks.disposeContent();
    };
  },
}));
vi.mock('../audit/audit_sidebar', () => ({
  mountAuditSidebar: (...args: unknown[]): unknown => {
    const slot = args[0] as HTMLElement;
    const el = marker('audit');
    slot.append(el);
    return (): void => {
      el.remove();
      mocks.disposeAudit();
    };
  },
}));
vi.mock('../durable_sidebar/durable_sidebar', () => ({
  mountDurableSidebar: (...args: unknown[]): unknown => {
    const slot = args[0] as HTMLElement;
    const el = marker('durable');
    slot.append(el);
    return (): void => {
      el.remove();
      mocks.disposeDurable();
    };
  },
}));
vi.mock('../flyout/flyout_panel', () => ({
  mountTodoFlyout: (): (() => void) => {
    mocks.mountFlyout();
    return (): void => {
      mocks.disposeFlyout();
    };
  },
}));
vi.mock('../chat/mount_chat_sidebar', () => ({
  mountChatSidebar: (...args: unknown[]): unknown => {
    const slot = args[0] as HTMLElement;
    const el = marker('chat-dock');
    slot.append(el);
    return (): void => {
      el.remove();
      mocks.disposeChatDock();
    };
  },
}));
vi.mock('../chat/mount_chat_page', () => ({
  mountChatPage: (...args: unknown[]): unknown => {
    const slot = args[0] as HTMLElement;
    const el = marker('chat-page');
    slot.append(el);
    return (): void => el.remove();
  },
  getLastSessionId: (): null => null,
}));
vi.mock('./profile_slot', () => ({
  mountProfileSlot: (...args: unknown[]): unknown => {
    const slot = args[0] as HTMLElement;
    const el = marker('profile');
    slot.append(el);
    return (): void => {
      el.remove();
      mocks.disposeChatPage();
    };
  },
}));
vi.mock('../../profile_resources', () => ({ profileResource: mocks.profileResource }));
vi.mock('../../shell/ordito_runtime', () => ({
  getOrditoRuntime: (): { isRunning: () => boolean } => ({ isRunning: (): boolean => true }),
  disposeOrditoRuntime: mocks.runtimeDispose,
}));

/** Builds a sentinel element with a testid. */
function marker(name: string): HTMLElement {
  const el = document.createElement('div');
  el.dataset.testid = `fake-${name}`;
  return el;
}

let putBodies: Record<string, unknown>[];
let profileData: { preferences?: Record<string, unknown> } | undefined;
let root: HTMLElement;
let dispose: (() => void) | undefined;

/** Mocked server capturing PUT /api/users/preferences bodies. */ function mockApi(): void {
  putBodies = [];
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'PUT') {
      putBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    }
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetchMock);
}

/** Profile accessor stub: wakes on data availability. */
function stubProfile(): void {
  mocks.profileResource.mockReturnValue(() => ({ data: profileData }));
}

/** Mounts the shell and settles hydration effects. */
async function mountShell(): Promise<void> {
  dispose = appShellView(root);
  await settle();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('localStorage', localStorageMock);
  localStorageMock.store = {};
  mockApi();
  profileData = undefined;
  stubProfile();
  shellState.reset();
  auditSidebar.reset();
  root = document.createElement('div');
  document.body.append(root);
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  root.remove();
  vi.unstubAllGlobals();
});

describe('todos layout', () => {
  it('mounts the header, filter bar, content container and sidebars', async () => {
    await mountShell();
    expect(root.querySelector('[data-testid="app-shell"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="fake-filter-bar"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="fake-content"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="fake-audit"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="fake-durable"]')).not.toBeNull();
    expect(mocks.mountFlyout).toHaveBeenCalledTimes(1);
  });

  it('renders the header controls', async () => {
    await mountShell();
    const labels = Array.from(root.querySelectorAll('button')).map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(labels).toContain('Search todos');
    expect(labels).toContain('Show assistant');
    expect(labels).toContain('Show chat');
    expect(labels).toContain('Show activity log');
    expect(labels).toContain('Profile');
    expect(labels).toContain('Logout');
  });

  it('renders the header icons as SVGs', async () => {
    await mountShell();
    const searchButton = root.querySelector('button[aria-label="Search todos"]');
    expect(searchButton?.querySelector('svg')).not.toBeNull();
    const assistantButton = root.querySelector('button[aria-label="Show assistant"]');
    expect(assistantButton?.querySelector('svg')).not.toBeNull();
  });

  it('toggles the chat dock from the header toggle', async () => {
    await mountShell();
    const chatButton = root.querySelector('button[aria-label="Show chat"]');
    userEvent.click(chatButton as Element);
    await settle();
    expect(root.querySelector('[data-testid="fake-chat-dock"]')).not.toBeNull();
    expect(putBodies).toEqual([{ chatSidebarOpen: true }]);
    userEvent.click(root.querySelector('button[aria-label="Hide chat sidebar"]') as Element);
    await settle();
    expect(root.querySelector('[data-testid="fake-chat-dock"]')).toBeNull();
  });

  it('hydrates the chat dock and audit sidebar from stored preferences', async () => {
    profileData = { preferences: { chatSidebarOpen: true, activitySidebarOpen: true } };
    stubProfile();
    await mountShell();
    await settle();
    expect(root.querySelector('[data-testid="fake-chat-dock"]')).not.toBeNull();
    expect(auditSidebar.expanded()).toBe(true);
  });

  it('persists audit sidebar toggles to preferences', async () => {
    await mountShell();
    auditSidebar.setExpanded(true);
    await settle();
    expect(putBodies).toEqual([{ activitySidebarOpen: true }]);
  });
});

describe('view switching', () => {
  it('switches to the chat page and back', async () => {
    await mountShell();
    shellState.showView('chat');
    await settle();
    expect(root.querySelector('[data-testid="fake-chat-page"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="app-shell"]')).toBeNull();
    expect(mocks.disposeFilterBar).toHaveBeenCalled();
    shellState.showView('todos');
    await settle();
    expect(root.querySelector('[data-testid="fake-chat-page"]')).toBeNull();
    expect(root.querySelector('[data-testid="fake-filter-bar"]')).not.toBeNull();
  });

  it('switches to the profile page and back', async () => {
    await mountShell();
    shellState.showView('profile');
    await settle();
    expect(root.querySelector('[data-testid="fake-profile"]')).not.toBeNull();
    shellState.showView('todos');
    await settle();
    expect(root.querySelector('[data-testid="fake-profile"]')).toBeNull();
  });
});

describe('teardown', () => {
  it('disposes the views, flyout and the runtime bridge', async () => {
    await mountShell();
    dispose?.();
    dispose = undefined;
    expect(mocks.disposeFilterBar).toHaveBeenCalled();
    expect(mocks.disposeContent).toHaveBeenCalled();
    expect(mocks.disposeAudit).toHaveBeenCalled();
    expect(mocks.disposeDurable).toHaveBeenCalled();
    expect(mocks.disposeFlyout).toHaveBeenCalled();
    expect(mocks.runtimeDispose).toHaveBeenCalled();
    expect(root.children.length).toBe(0);
  });
});
