import { clearResourceCache } from '@orditojs/core';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiRequest } from '../api/http';
import { useTags } from './use_tags';

vi.mock('../api/http', () => ({
  apiRequest: vi.fn(),
  getAuthToken: vi.fn(() => 'token'),
}));

describe('useTags', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
  });

  it('returns sorted tags from the server', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ tags: ['agent', 'gtd:next', 'source:rss'] });

    const { result } = renderHook(() => useTags());

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.allTags).toEqual(['agent', 'gtd:next', 'source:rss']);
    expect(result.current.error).toBeNull();
    expect(apiRequest).toHaveBeenCalledWith('/api/todos/tags', { signal: expect.any(AbortSignal) });
  });

  it('returns an empty list when the server has no tags', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ tags: [] });

    const { result } = renderHook(() => useTags());

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.allTags).toEqual([]);
    expect(result.current.error).toBeNull();
  });

  it('exposes errors from the server', async () => {
    vi.mocked(apiRequest).mockRejectedValue(new Error('Unauthorized'));

    const { result } = renderHook(() => useTags());

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.allTags).toEqual([]);
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe('Unauthorized');
  });
});
