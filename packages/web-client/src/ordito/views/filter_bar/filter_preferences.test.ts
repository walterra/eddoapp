/**
 * Tests for filter-preference persistence: profile reads, coalescing
 * debounced writes, and the PUT payload shape.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createPreferenceWriter,
  fetchFilterPreferences,
  saveFilterPreferences,
} from './filter_preferences';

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

/** Captures every PUT body sent through the mocked fetch. */
function mockApi(responses: { profile?: unknown }): ReturnType<typeof vi.fn> & {
  putBodies: Record<string, unknown>[];
} {
  const putBodies: Record<string, unknown>[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === 'PUT') {
      putBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return jsonResponse({ preferences: {} });
    }
    if (url.endsWith('/api/users/profile')) {
      return responses.profile === undefined
        ? new Response(null, { status: 404 })
        : jsonResponse(responses.profile);
    }
    return new Response(null, { status: 204 });
  }) as ReturnType<typeof vi.fn> & { putBodies: Record<string, unknown>[] };
  fetchMock.putBodies = putBodies;
  return fetchMock;
}

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('fetchFilterPreferences', () => {
  it('reads the preferences fragment from the profile response', async () => {
    vi.stubGlobal(
      'fetch',
      mockApi({
        profile: {
          preferences: { selectedTags: ['errand'], selectedStatus: 'incomplete' },
        },
      }),
    );
    const prefs = await fetchFilterPreferences();
    expect(prefs).toEqual({ selectedTags: ['errand'], selectedStatus: 'incomplete' });
  });

  it('returns null when the profile carries no preferences', async () => {
    vi.stubGlobal('fetch', mockApi({ profile: {} }));
    expect(await fetchFilterPreferences()).toBeNull();
  });
});

describe('saveFilterPreferences', () => {
  it('PUTs the update as JSON to /api/users/preferences', async () => {
    const fetchMock = mockApi({});
    vi.stubGlobal('fetch', fetchMock);
    await saveFilterPreferences({ selectedStatus: 'completed', viewMode: 'kanban' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/users/preferences',
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(fetchMock.putBodies[0]).toEqual({ selectedStatus: 'completed', viewMode: 'kanban' });
  });
});

describe('createPreferenceWriter', () => {
  it('coalesces rapid changes into one debounced write', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => undefined);
    const writer = createPreferenceWriter({ delayMs: 300, save });
    writer.queue({ selectedStatus: 'incomplete' });
    writer.queue({ selectedStatus: 'completed' });
    writer.queue({ viewMode: 'kanban' });
    await vi.advanceTimersByTimeAsync(299);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ selectedStatus: 'completed', viewMode: 'kanban' });
  });

  it('re-arms the debounce on every queue call', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => undefined);
    const writer = createPreferenceWriter({ delayMs: 300, save });
    writer.queue({ selectedTags: ['a'] });
    await vi.advanceTimersByTimeAsync(200);
    writer.queue({ selectedTags: ['a', 'b'] });
    await vi.advanceTimersByTimeAsync(200);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('flush writes pending updates immediately and clears them', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => undefined);
    const writer = createPreferenceWriter({ delayMs: 300, save });
    writer.queue({ selectedStatus: 'completed' });
    await writer.flush();
    expect(save).toHaveBeenCalledTimes(1);
    await writer.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('cancel drops pending updates', async () => {
    vi.useFakeTimers();
    const save = vi.fn(async () => undefined);
    const writer = createPreferenceWriter({ delayMs: 300, save });
    writer.queue({ selectedStatus: 'completed' });
    writer.cancel();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).not.toHaveBeenCalled();
  });

  it('reports save failures through onError', async () => {
    const onError = vi.fn();
    const writer = createPreferenceWriter({
      delayMs: 0,
      onError,
      save: async () => {
        throw new Error('boom');
      },
    });
    writer.queue({ selectedStatus: 'all' });
    await writer.flush();
    expect(onError).toHaveBeenCalled();
  });
});
