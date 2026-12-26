/**
 * React hook for context management and filtering.
 * Fetches distinct contexts from the server, wrapped in TanStack Query for caching.
 */
import { useQuery } from '@tanstack/react-query';

import { fetchContexts } from '../api/http';

export interface EddoContextsState {
  /** All unique contexts from existing todos */
  allContexts: string[];
  /** Whether contexts are currently being loaded */
  isLoading: boolean;
  /** Error if contexts failed to load */
  error: Error | null;
}

/**
 * Hook for fetching all existing contexts for filtering.
 * Results remain cached during sync and refresh after their stale interval.
 *
 * @return contexts state with sorted context names, loading flag and error
 */
export const useEddoContexts = (): EddoContextsState => {
  const { data, isLoading, error } = useQuery({
    queryKey: ['contexts'],
    queryFn: fetchContexts,
    staleTime: 5 * 60 * 1000,
  });

  return {
    allContexts: data ?? [],
    isLoading,
    error: error as Error | null,
  };
};
