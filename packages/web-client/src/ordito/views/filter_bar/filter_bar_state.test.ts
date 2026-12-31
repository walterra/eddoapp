/**
 * Tests for the filter-bar state: defaults, selection semantics, period
 * navigation, the view-mode signal contract, persistence round-trips
 * through a mocked fetch, and hydration of stored preferences.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FilterBarState } from './filter_bar_state';
import {
  createFilterBarState,
  hydrateFilterBar,
  loadFilterBarPreferences,
  resetFilterBarState,
} from './filter_bar_state';
import type { StoredFilterPreferences } from './filter_bar_types';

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

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Mocked server capturing PUT bodies; GET profile serves the fixture. */
function mockApi(profile: StoredFilterPreferences | null) {
  const putBodies: Record<string, unknown>[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === 'PUT') {
      putBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return jsonResponse({ preferences: {} });
    }
    if (url.endsWith('/api/users/profile')) {
      return profile === null ? jsonResponse({}) : jsonResponse({ preferences: profile });
    }
    return new Response(null, { status: 204 });
  });
  return { fetchMock, putBodies };
}

let state: FilterBarState;

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
  resetFilterBarState();
  state = createFilterBarState();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('defaults', () => {
  it('starts on all statuses, week range, table mode, and empty selections', () => {
    expect(state.status()).toBe('all');
    expect(state.timeTracking()).toBe('all');
    expect(state.timeRange()).toEqual({ type: 'current-week' });
    expect(state.selectedTags()).toEqual([]);
    expect(state.selectedContexts()).toEqual([]);
    expect(state.viewMode()).toBe('table');
    expect(state.tableColumns().length).toBeGreaterThan(0);
  });
});

describe('selection semantics', () => {
  it('toggles tags in and out', () => {
    state.toggleTag('errand');
    state.toggleTag('home');
    expect(state.selectedTags()).toEqual(['errand', 'home']);
    state.toggleTag('errand');
    expect(state.selectedTags()).toEqual(['home']);
  });

  it('clears tags and contexts', () => {
    state.toggleContext('work');
    state.toggleTag('x');
    state.clearContexts();
    state.clearTags();
    expect(state.selectedContexts()).toEqual([]);
    expect(state.selectedTags()).toEqual([]);
  });

  it('selects single-choice filters', () => {
    state.setStatus('completed');
    state.setTimeTracking('tracking');
    expect(state.status()).toBe('completed');
    expect(state.timeTracking()).toBe('tracking');
  });
});

describe('period navigation', () => {
  it('shifts the anchor date per period', () => {
    state.setTimeRange({ type: 'current-month' });
    const before = state.currentDate().getTime();
    state.navigate('next');
    expect(state.currentDate().getTime()).toBeGreaterThan(before);
    state.navigate('prev');
    expect(state.currentDate().getTime()).toBe(before);
  });

  it('never moves the anchor for all-time', () => {
    state.setTimeRange({ type: 'all-time' });
    const before = state.currentDate();
    state.navigate('next');
    expect(state.currentDate()).toBe(before);
  });

  it('resets the anchor to today', () => {
    state.setTimeRange({ type: 'current-year' });
    state.navigate('next');
    state.resetToToday();
    expect(state.currentDate().getFullYear()).toBe(new Date().getFullYear());
  });
});

describe('view-mode signal', () => {
  it('updates the signal and persists the viewMode preference', async () => {
    vi.useFakeTimers();
    const { putBodies } = mockApi(null);
    vi.stubGlobal('fetch', vi.fn(putConsumer(putBodies)));
    state.setViewMode('kanban');
    expect(state.viewMode()).toBe('kanban');
    await vi.advanceTimersByTimeAsync(500);
    expect(putBodies).toEqual([{ viewMode: 'kanban' }]);
  });
});

describe('table columns', () => {
  it('persists the visible columns through the table preferences endpoint', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    state.setVisibleColumns(['status', 'title']);
    expect(state.tableColumns()).toEqual(['status', 'title']);
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(String(put?.[0])).toBe('/api/users/preferences');
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ tableColumns: ['status', 'title'] });
  });
});

describe('persistence round-trip', () => {
  it('queues filter changes into coalesced PUTs', async () => {
    vi.useFakeTimers();
    const { putBodies } = mockApi(null);
    vi.stubGlobal('fetch', vi.fn(putConsumer(putBodies)));
    state.setStatus('incomplete');
    state.toggleTag('errand');
    state.setTimeRange({ type: 'custom', startDate: '2026-01-01', endDate: '2026-02-01' });
    await vi.advanceTimersByTimeAsync(500);
    expect(putBodies).toHaveLength(1);
    expect(putBodies[0]).toEqual({
      selectedStatus: 'incomplete',
      selectedTags: ['errand'],
      selectedTimeRange: { type: 'custom', startDate: '2026-01-01', endDate: '2026-02-01' },
    });
  });

  it('writes navigation dates as ISO strings', async () => {
    vi.useFakeTimers();
    const { putBodies } = mockApi(null);
    vi.stubGlobal('fetch', vi.fn(putConsumer(putBodies)));
    state.resetToToday();
    await vi.advanceTimersByTimeAsync(500);
    const stored = putBodies[0]!['currentDate'] as string;
    expect(new Date(stored).getTime()).not.toBeNaN();
  });
});

describe('hydration', () => {
  it('applies stored preferences to the signals', () => {
    hydrateFilterBar(state, {
      selectedTags: ['home'],
      selectedContexts: ['work'],
      selectedStatus: 'completed',
      selectedTimeTracking: 'tracking',
      selectedTimeRange: { type: 'current-day' },
      currentDate: '2026-03-05T10:00:00.000Z',
      viewMode: 'kanban',
      tableColumns: ['title', 'due'],
      timezone: 'Europe/Berlin',
    });
    expect(state.selectedTags()).toEqual(['home']);
    expect(state.selectedContexts()).toEqual(['work']);
    expect(state.status()).toBe('completed');
    expect(state.timeTracking()).toBe('tracking');
    expect(state.timeRange()).toEqual({ type: 'current-day' });
    expect(state.currentDate().toISOString()).toBe('2026-03-05T10:00:00.000Z');
    expect(state.viewMode()).toBe('kanban');
    expect(state.tableColumns()).toEqual(['title', 'due']);
    expect(state.timeZone()).toBe('Europe/Berlin');
  });

  it('honors an explicitly empty column preference', () => {
    hydrateFilterBar(state, { tableColumns: [] });
    expect(state.tableColumns()).toEqual([]);
  });

  it('falls back to defaults for invalid stored values', () => {
    hydrateFilterBar(state, {
      selectedStatus: 'banana',
      selectedTimeTracking: 'nope',
      selectedTimeRange: { type: 'decade' as never },
      viewMode: 'carousel',
      currentDate: 'not-a-date',
    });
    expect(state.status()).toBe('all');
    expect(state.timeTracking()).toBe('all');
    expect(state.timeRange()).toEqual({ type: 'current-week' });
    expect(state.viewMode()).toBe('table');
    expect(Number.isNaN(state.currentDate().getTime())).toBe(false);
  });

  it('loads and applies preferences from the profile endpoint', async () => {
    const { fetchMock } = mockApi({ selectedStatus: 'completed' });
    vi.stubGlobal('fetch', fetchMock);
    await expect(loadFilterBarPreferences(state)).resolves.toBe(true);
    expect(state.status()).toBe('completed');
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('/api/users/profile');
  });

  it('does not let a late profile response overwrite a user action', async () => {
    let resolveProfile: ((response: Response) => void) | undefined;
    const putBodies: Record<string, unknown>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === 'PUT') {
          putBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
          return Promise.resolve(jsonResponse({}));
        }
        if (String(input).endsWith('/api/users/profile')) {
          return new Promise<Response>((resolve) => {
            resolveProfile = resolve;
          });
        }
        return Promise.resolve(new Response(null, { status: 204 }));
      }),
    );

    const loading = loadFilterBarPreferences(state);
    state.setViewMode('kanban');
    resolveProfile?.(
      jsonResponse({ preferences: { viewMode: 'table', selectedStatus: 'completed' } }),
    );
    await expect(loading).resolves.toBe(true);

    expect(state.viewMode()).toBe('kanban');
    expect(state.status()).toBe('all');
    await state.writer.flush();
    expect(putBodies).toEqual([{ viewMode: 'kanban' }]);
  });

  it('reports fetch failures without touching the signals', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'nope' }), { status: 401 })),
    );
    await expect(loadFilterBarPreferences(state)).resolves.toBe(false);
    expect(state.status()).toBe('all');
  });
});

/** Builds a fetch stand-in serving only PUT-capture behavior. */
function putConsumer(putBodies: Record<string, unknown>[]) {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (init?.method === 'PUT') {
      putBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return jsonResponse({ preferences: {} });
    }
    if (url.endsWith('/api/users/profile')) return jsonResponse({});
    return new Response(null, { status: 204 });
  };
}
