/**
 * Hook for tag management and autocomplete, backed by the ordito
 * tagsResource (key ["todos", "tags"]).
 */

import { useMemo } from 'react';

import { tagsResource } from '../ordito/todo_resources';
import { useResourceResult } from './use_resource_result';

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
 *
 * @return tags state with sorted tag names, loading flag and error
 */
export const useTags = (): TagsState => {
  const source = useMemo(() => tagsResource(), []);
  const result = useResourceResult(source);

  return {
    allTags: result.data ?? [],
    isLoading: result.isLoading,
    error: result.error as Error | null,
  };
};
