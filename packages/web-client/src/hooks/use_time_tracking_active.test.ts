import { clearResourceCache } from '@orditojs/core';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiRequest } from '../api/http';
import { useTimeTrackingActive } from './use_time_tracking_active';

vi.mock('../api/http', () => ({
  apiRequest: vi.fn(),
  getAuthToken: vi.fn(() => 'token'),
}));

describe('useTimeTrackingActive', () => {
  beforeEach(() => {
    clearResourceCache();
    vi.clearAllMocks();
  });

  it('returns active todo IDs from the server', async () => {
    vi.mocked(apiRequest).mockResolvedValue({ ids: ['todo-1', 'todo-2'] });

    const { result } = renderHook(() => useTimeTrackingActive());

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual(['todo-1', 'todo-2']);
    expect(apiRequest).toHaveBeenCalledWith('/api/todos/active', {
      signal: expect.any(AbortSignal),
    });
  });

  it('does not fetch when disabled', () => {
    const { result } = renderHook(() => useTimeTrackingActive({ enabled: false }));

    expect(result.current.data).toBeUndefined();
    expect(result.current.isLoading).toBe(false);
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
