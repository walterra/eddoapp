import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchTags } from '../api/http';
import { useTags } from './use_tags';

vi.mock('../api/http', () => ({
  fetchTags: vi.fn(),
}));

describe('useTags', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
      },
    });
    vi.clearAllMocks();
  });

  afterEach(() => {
    queryClient.clear();
  });

  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);

  it('returns sorted tags from the server', async () => {
    vi.mocked(fetchTags).mockResolvedValue(['agent', 'gtd:next', 'source:rss']);

    const { result } = renderHook(() => useTags(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.allTags).toEqual(['agent', 'gtd:next', 'source:rss']);
    expect(result.current.error).toBeNull();
    expect(fetchTags).toHaveBeenCalledOnce();
  });

  it('returns an empty list when the server has no tags', async () => {
    vi.mocked(fetchTags).mockResolvedValue([]);

    const { result } = renderHook(() => useTags(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.allTags).toEqual([]);
    expect(result.current.error).toBeNull();
  });

  it('exposes errors from the server', async () => {
    vi.mocked(fetchTags).mockRejectedValue(new Error('Unauthorized'));

    const { result } = renderHook(() => useTags(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.allTags).toEqual([]);
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe('Unauthorized');
  });
});
