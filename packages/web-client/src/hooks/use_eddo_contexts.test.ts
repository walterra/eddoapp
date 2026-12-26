import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchContexts } from '../api/http';
import { useEddoContexts } from './use_eddo_contexts';

vi.mock('../api/http', () => ({
  fetchContexts: vi.fn(),
}));

describe('useEddoContexts', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
      },
    });
    vi.clearAllMocks();
  });

  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);

  it('returns contexts from the server', async () => {
    vi.mocked(fetchContexts).mockResolvedValue(['email', 'read-later', 'work']);

    const { result } = renderHook(() => useEddoContexts(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.allContexts).toEqual(['email', 'read-later', 'work']);
    expect(result.current.error).toBeNull();
    expect(fetchContexts).toHaveBeenCalledOnce();
  });

  it('returns an empty list when the server has no contexts', async () => {
    vi.mocked(fetchContexts).mockResolvedValue([]);

    const { result } = renderHook(() => useEddoContexts(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.allContexts).toEqual([]);
  });

  it('exposes errors from the server', async () => {
    vi.mocked(fetchContexts).mockRejectedValue(new Error('Internal server error'));

    const { result } = renderHook(() => useEddoContexts(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.allContexts).toEqual([]);
    expect(result.current.error?.message).toBe('Internal server error');
  });
});
