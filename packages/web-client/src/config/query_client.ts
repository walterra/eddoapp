import { QueryClient } from '@tanstack/react-query';

/**
 * Creates and configures a QueryClient for TanStack Query against the server API.
 *
 * Configuration philosophy:
 * - staleTime: Infinity - Data never auto-refetches; the SSE changes feed and
 *   mutation invalidation handle freshness, and each query hook owns its staleness
 * - gcTime: 5 minutes - Short cache lifetime to prevent memory bloat during navigation
 * - retry: 1 - Limited retries; query hooks control their own refetch behavior
 * - refetchOnWindowFocus: false - Changes feed handles real-time updates
 * - refetchOnReconnect: false - Changes feed handles reconnection scenarios
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: Infinity,
        gcTime: 1000 * 60 * 5, // 5 minutes - prevents memory bloat on navigation
        retry: 1,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      },
    },
  });
}
