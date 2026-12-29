/**
 * Tests for the ordito audit sidebar: collapsed toggle, entry rendering from
 * the stream store, source filter, flyout opening, stream lifecycle.
 */
import { clearResourceCache } from '@orditojs/core';
import { settle, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuditLogAlpha1 } from '@eddo/core-shared';

import {
  addAuditEntries,
  createEmptyBuckets,
  resetAuditStreamStore,
} from '../../audit_stream_store';
import { authState } from '../auth/auth_state';
import { flyout } from '../flyout/flyout_state';
import { ensureAuditStyles, mountAuditSidebar } from './audit_sidebar';
import { auditSidebar } from './audit_sidebar_state';

/** Minimal audit entry fixture. */
function makeEntry(overrides: Partial<AuditLogAlpha1> = {}): AuditLogAlpha1 {
  return {
    _id: '2026-12-28T10:00:00.000Z',
    action: 'update',
    after: { title: 'Buy oat milk' },
    entityId: 'todo-1',
    entityType: 'todo',
    source: 'web',
    timestamp: '2026-12-28T10:00:00.000Z',
    version: 'audit_alpha1',
    ...overrides,
  };
}

/** Recording EventSource stub. */
class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readonly listeners = new Map<string, (event: MessageEvent) => void>();

  closed = false;

  onerror: (() => void) | null = null;

  onopen: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, handler: (event: MessageEvent) => void): void {
    this.listeners.set(type, handler);
  }

  close(): void {
    this.closed = true;
  }

  emit(type: string, data: string): void {
    this.listeners.get(type)?.({ data, lastEventId: '' } as MessageEvent);
  }
}

/** Mounts the sidebar into a fresh slot element. */
function mountSidebar(): { slot: HTMLElement; dispose: () => void } {
  const slot = document.createElement('div');
  document.body.append(slot);
  const dispose = mountAuditSidebar(slot);
  return { slot, dispose };
}

/** In-memory localStorage stub: Node 26's built-in global is unavailable
 * without --localstorage-file and shadows the jsdom one. */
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
};

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/api/audit-log/by-source')) {
        return new Response(
          JSON.stringify({ entriesBySource: { ...createEmptyBuckets(), web: [makeEntry()] } }),
          { headers: { 'Content-Type': 'application/json' }, status: 200 },
        );
      }
      return new Response(JSON.stringify({ title: 'todo' }), {
        headers: { 'Content-Type': 'application/json' },
        status: 200,
      });
    }),
  );
  clearResourceCache();
  resetAuditStreamStore();
  auditSidebar.reset();
  resetFlyout();
});

afterEach(() => {
  authState.logout();
  localStorage.clear();
  vi.unstubAllGlobals();
});

/** Resets the flyout open id between tests. */
function resetFlyout(): void {
  flyout.closeFlyout();
}

/** Signs in the module auth state with a valid unexpired token. */
function signIn(): void {
  const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }));
  localStorage.setItem(
    'authToken',
    JSON.stringify({ token: `header.${payload}.sig`, username: 'tester' }),
  );
  authState.hydrate();
}

describe('audit sidebar', () => {
  it('renders the collapsed toggle while collapsed', async () => {
    signIn();
    const { slot, dispose } = mountSidebar();
    await settle();
    expect(slot.querySelector('[data-testid="audit-collapsed-toggle"]')).not.toBeNull();
    expect(slot.querySelector('[data-testid="audit-sidebar"]')).toBeNull();
    dispose();
    expect(slot.childElementCount).toBe(0);
  });

  it('expands via the toggle and shows the sidebar with stream connected', async () => {
    signIn();
    const { slot, dispose } = mountSidebar();
    await settle();
    auditSidebar.setExpanded(true);
    await settle();
    const sidebar = slot.querySelector('[data-testid="audit-sidebar"]');
    expect(sidebar).not.toBeNull();
    expect(FakeEventSource.instances).toHaveLength(1);
    // Entry rendered after the initial fetch merges into the store (the SWR
    // revalidation settles on a timer tick, so wait past one).
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 100));
    await waitFor(() => expect(slot.textContent).toContain('Buy oat milk'));
    dispose();
  });

  it('filters entries by source', async () => {
    signIn();
    addAuditEntries([makeEntry({ _id: 'e1', entityId: 'a' })], 20);
    addAuditEntries([makeEntry({ _id: 'e2', source: 'mcp', entityId: 'b' })], 20);
    auditSidebar.setExpanded(true);
    const { slot, dispose } = mountSidebar();
    await settle();
    expect(slot.querySelector('[data-testid="audit-filter-mcp"]')).not.toBeNull();
    auditSidebar.setSourceFilter('mcp');
    await settle();
    const shown = slot.querySelectorAll('[data-testid="audit-entries"] button');
    expect(shown).toHaveLength(1);
    expect(slot.textContent).toContain('Buy oat milk');
    auditSidebar.setSourceFilter('all');
    await settle();
    expect(
      slot.querySelectorAll('[data-testid="audit-entries"] button').length,
    ).toBeGreaterThanOrEqual(2);
    dispose();
  });

  it('opens the flyout when an entry is clicked', async () => {
    signIn();
    addAuditEntries([makeEntry({ entityId: 'entity-42' })], 20);
    auditSidebar.setExpanded(true);
    const { slot, dispose } = mountSidebar();
    await settle();
    const entryButton = slot.querySelector('[data-testid="audit-entries"] button');
    expect(entryButton).not.toBeNull();
    (entryButton as HTMLButtonElement).click();
    expect(flyout.openTodoId.peek()).toBe('entity-42');
    dispose();
  });

  it('collapses via the header button', async () => {
    signIn();
    auditSidebar.setExpanded(true);
    const { slot, dispose } = mountSidebar();
    await settle();
    const collapse = slot.querySelector('[data-testid="audit-collapse"]');
    expect(collapse).not.toBeNull();
    (collapse as HTMLButtonElement).click();
    await settle();
    expect(auditSidebar.expanded.peek()).toBe(false);
    expect(slot.querySelector('[data-testid="audit-collapsed-toggle"]')).not.toBeNull();
    dispose();
  });

  it('stops the stream on teardown', async () => {
    signIn();
    auditSidebar.setExpanded(true);
    const { dispose } = mountSidebar();
    await settle();
    const source = FakeEventSource.instances[0];
    expect(source.closed).toBe(false);
    dispose();
    expect(source.closed).toBe(true);
  });

  it('injects the audit stylesheet exactly once', () => {
    ensureAuditStyles();
    ensureAuditStyles();
    expect(document.querySelectorAll('#ordito-audit-styles')).toHaveLength(1);
    const style = document.getElementById('ordito-audit-styles');
    expect(style?.textContent).toContain('ob-audit');
    expect(style?.textContent).toContain('var(--ob-surface)');
    style?.remove();
  });

  it('renders palette-driven classes instead of tailwind dark variants', async () => {
    auditSidebar.setExpanded(true);
    const { slot, dispose } = mountSidebar();
    await settle();
    const aside = slot.querySelector('[data-testid="audit-sidebar"]');
    expect(aside?.classList.contains('ob-audit')).toBe(true);
    expect(slot.innerHTML).not.toContain('dark:');
    dispose();
  });
});
