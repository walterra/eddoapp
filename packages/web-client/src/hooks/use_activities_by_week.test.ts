import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { type ReactNode, createElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchActivityTodos } from '../api/http';
import { useActivitiesByWeek } from './use_activities_by_week';

vi.mock('../api/http', () => ({
  fetchActivityTodos: vi.fn(),
}));

describe('useActivitiesByWeek', () => {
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

  it('expands activity entries within the requested UTC week', async () => {
    vi.mocked(fetchActivityTodos).mockResolvedValue([
      {
        _id: 'todo-1',
        active: {
          '2026-01-04T22:00:00.000Z': '2026-01-04T23:00:00.000Z',
          '2026-01-05T09:00:00.000Z': '2026-01-05T10:00:00.000Z',
          '2026-02-01T10:00:00.000Z': '2026-02-01T11:00:00.000Z',
        },
      },
    ]);

    const { result } = renderHook(
      () =>
        useActivitiesByWeek({
          endDate: '2026-01-11',
          startDate: '2026-01-05',
          timeZone: 'UTC',
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toHaveLength(1);
    expect(result.current.data?.[0]?.from).toBe('2026-01-05T09:00:00.000Z');
    expect(result.current.data?.[0]?.to).toBe('2026-01-05T10:00:00.000Z');
    expect(result.current.data?.[0]?.id).toBe('todo-1');
    expect(fetchActivityTodos).toHaveBeenCalledOnce();
  });

  it('sorts expanded activities by start time ascending', async () => {
    vi.mocked(fetchActivityTodos).mockResolvedValue([
      {
        _id: 'todo-1',
        active: {
          '2026-01-06T14:00:00.000Z': '2026-01-06T15:00:00.000Z',
          '2026-01-05T08:00:00.000Z': '2026-01-05T09:00:00.000Z',
        },
      },
    ]);

    const { result } = renderHook(
      () =>
        useActivitiesByWeek({
          endDate: '2026-01-11',
          startDate: '2026-01-05',
          timeZone: 'UTC',
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.map((activity) => activity.from)).toEqual([
      '2026-01-05T08:00:00.000Z',
      '2026-01-06T14:00:00.000Z',
    ]);
  });

  it('does not fetch when disabled', () => {
    const { result } = renderHook(
      () =>
        useActivitiesByWeek({
          enabled: false,
          endDate: '2026-01-11',
          startDate: '2026-01-05',
          timeZone: 'UTC',
        }),
      { wrapper },
    );

    expect(result.current.isPending).toBe(true);
    expect(fetchActivityTodos).not.toHaveBeenCalled();
  });
});
