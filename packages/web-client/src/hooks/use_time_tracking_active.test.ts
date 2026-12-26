import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchActiveTodoIds } from '../api/http';
import { useTimeTrackingActive } from './use_time_tracking_active';

vi.mock('../api/http', () => ({
  fetchActiveTodoIds: vi.fn(),
}));

describe('useTimeTrackingActive', () => {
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

  it('returns active todo IDs from the server', async () => {
    vi.mocked(fetchActiveTodoIds).mockResolvedValue(['todo-1', 'todo-2']);

    const { result } = renderHook(() => useTimeTrackingActive(), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual(['todo-1', 'todo-2']);
    expect(fetchActiveTodoIds).toHaveBeenCalledOnce();
  });

  it('does not fetch when disabled', async () => {
    vi.mocked(fetchActiveTodoIds).mockResolvedValue(['todo-1']);

    const { result } = renderHook(() => useTimeTrackingActive({ enabled: false }), { wrapper });

    expect(result.current.isPending).toBe(true);
    expect(fetchActiveTodoIds).not.toHaveBeenCalled();
  });
});
