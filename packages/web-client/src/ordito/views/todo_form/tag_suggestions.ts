/**
 * Pure helpers for the tag entry's suggestion list, mirroring the React
 * TagInput's suggestion behavior (`src/components/tag_input_helpers.ts`).
 */

/** Suggestions shown at once; the React list caps at five. */
export const MAX_TAG_SUGGESTIONS = 5;

/**
 * Filters suggestions: case-insensitive substring match on the input,
 * excluding tags already added, capped at {@link MAX_TAG_SUGGESTIONS}.
 *
 * @param suggestions all known tags (e.g. from tagsResource)
 * @param inputValue the entry input's current value
 * @param existingTags tags already on the form
 * @return the suggestions to show, in source order
 */
export function filterTagSuggestions(
  suggestions: readonly string[],
  inputValue: string,
  existingTags: readonly string[],
): string[] {
  return suggestions
    .filter(
      (suggestion) =>
        suggestion.toLowerCase().includes(inputValue.toLowerCase()) &&
        !existingTags.includes(suggestion),
    )
    .slice(0, MAX_TAG_SUGGESTIONS);
}

/**
 * Moves the highlighted suggestion index with wraparound: ArrowDown past
 * the end wraps to 0, ArrowUp past the start wraps to the last item.
 *
 * @param key the arrow key pressed
 * @param currentIndex the highlighted index (-1 = none)
 * @param totalItems number of visible suggestions
 * @return the next highlighted index
 */
export function moveSuggestionIndex(
  key: 'ArrowDown' | 'ArrowUp',
  currentIndex: number,
  totalItems: number,
): number {
  if (key === 'ArrowDown') {
    return currentIndex < totalItems - 1 ? currentIndex + 1 : 0;
  }
  return currentIndex > 0 ? currentIndex - 1 : totalItems - 1;
}

/**
 * Resolves what Enter adds: the highlighted suggestion when the list is
 * open with a selection, otherwise the trimmed entry value.
 *
 * @param showSuggestions whether the suggestion list is visible
 * @param selectedIndex the highlighted index (-1 = none)
 * @param filteredSuggestions the visible suggestions
 * @param inputValue the entry input's current value
 * @return the tag to add, or '' when nothing is selected
 */
export function resolveEnterTag(
  showSuggestions: boolean,
  selectedIndex: number,
  filteredSuggestions: readonly string[],
  inputValue: string,
): string {
  if (showSuggestions && selectedIndex >= 0 && selectedIndex < filteredSuggestions.length) {
    return filteredSuggestions[selectedIndex];
  }
  return inputValue.trim();
}
