/**
 * Tests for column preference load/save.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fetchTableColumnIds,
  fetchTableColumnSizes,
  saveTableColumnIds,
  saveTableColumnSizes,
} from './table_preferences';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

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

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchTableColumnIds', () => {
  it('reads tableColumns from the profile preferences', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ preferences: { tableColumns: ['id', 'title'] } })),
    );

    await expect(fetchTableColumnIds()).resolves.toEqual(['id', 'title']);
  });

  it('returns null when no columns are stored', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ preferences: {} })),
    );

    await expect(fetchTableColumnIds()).resolves.toBeNull();
  });

  it('returns null when the profile carries no preferences', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({})),
    );

    await expect(fetchTableColumnIds()).resolves.toBeNull();
  });
});

describe('saveTableColumnIds', () => {
  it('writes the column ids through the preferences endpoint', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: true }));
    vi.stubGlobal('fetch', fetchMock);

    await saveTableColumnIds(['title', 'due']);

    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/users/preferences');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ tableColumns: ['title', 'due'] });
  });
});

describe('column sizes', () => {
  it('reads tableColumnSizes from the profile preferences', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ preferences: { tableColumnSizes: { title: 420, due: 100 } } }),
      ),
    );

    await expect(fetchTableColumnSizes()).resolves.toEqual({ title: 420, due: 100 });
  });

  it('returns null when no sizes are stored', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ preferences: {} })),
    );

    await expect(fetchTableColumnSizes()).resolves.toBeNull();
  });

  it('writes the sizes through the preferences endpoint', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ success: true }));
    vi.stubGlobal('fetch', fetchMock);

    await saveTableColumnSizes({ title: 420 });

    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/users/preferences');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(String(init.body))).toEqual({ tableColumnSizes: { title: 420 } });
  });
});
