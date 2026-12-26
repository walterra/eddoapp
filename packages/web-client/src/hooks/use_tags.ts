/**
 * React hook for tag management and autocomplete.
 * Fetches distinct tags from the server, wrapped in TanStack Query for caching.
 */
import { useQuery } from '@tanstack/react-query';

import { fetchTags } from '../api/http';

export interface TagsState {
  /** All unique tags from existing todos */
  allTags: string[];
  /** Whether tags are currently being loaded */
  isLoading: boolean;
  /** Error if tags failed to load */
  error: Error | null;
}

/**
 * Hook for fetching all existing tags for autocomplete.
 * Results remain cached during sync and refresh after their stale interval.
 *
 * @return tags state with sorted tag names, loading flag and error
 */
export const useTags = (): TagsState => {
  const { data, isLoading, error } = useQuery({
    queryKey: ['tags'],
    queryFn: fetchTags,
    staleTime: 5 * 60 * 1000,
  });

  return {
    allTags: data ?? [],
    isLoading,
    error: error as Error | null,
  };
};
