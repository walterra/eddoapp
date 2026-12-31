/**
 * Filter-preference persistence for the ordito filter bar.
 *
 * Reads and writes the same user-preferences the React app uses
 * (hooks/use_filter_preferences.ts + hooks/use_view_preferences.ts):
 * GET /api/users/profile returns the stored values inside `preferences`,
 * PUT /api/users/preferences writes them (apiRequest in src/api/http.ts
 * attaches the auth token). Writes are debounced and coalesced: rapid
 * changes merge into one PUT with the latest value per key.
 */

import { apiRequest } from '../../../api/http';

import type { FilterPreferenceUpdate, StoredFilterPreferences } from './filter_bar_types';

/** Profile response fragment carrying the filter-bar preferences. */
interface ProfilePreferencesResponse {
  readonly preferences?: StoredFilterPreferences;
}

/** The merged pending update the debounced writer flushes. */
type PendingUpdate = FilterPreferenceUpdate & { readonly currentDate?: string };

/** A coalescing, debounced preference writer. */
export interface PreferenceWriter {
  /** Merges fields into the pending update and (re)arms the debounce. */
  queue(update: FilterPreferenceUpdate): void;
  /** Writes the pending update immediately, if any. */
  flush(): Promise<void>;
  /** Drops pending updates and cancels the timer. */
  cancel(): void;
}

/**
 * Reads the stored filter preferences from the user profile.
 *
 * @return the stored preferences, or null when the profile has none
 */
export async function fetchFilterPreferences(): Promise<StoredFilterPreferences | null> {
  const profile = await apiRequest<ProfilePreferencesResponse>('/api/users/profile');
  return profile.preferences ?? null;
}

/**
 * Persists filter preferences.
 *
 * @param update the fields to write; omitted keys stay untouched server-side
 */
export async function saveFilterPreferences(update: FilterPreferenceUpdate): Promise<void> {
  await apiRequest<unknown>('/api/users/preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  });
}

/**
 * Builds a coalescing debounced writer for preference updates.
 *
 * Queued fields merge into one pending payload; the payload writes once
 * the debounce window elapses with no further change. Failures are
 * reported through onError (defaults to console.error).
 *
 * @param options debounce window (default 300ms), failure callback, and
 *   an injectable save function for tests
 * @return the writer handle
 */
export function createPreferenceWriter(
  options: {
    readonly delayMs?: number;
    readonly onError?: (error: unknown) => void;
    readonly save?: (update: FilterPreferenceUpdate) => Promise<void>;
  } = {},
): PreferenceWriter {
  const delayMs = options.delayMs ?? 300;
  const onError =
    options.onError ?? ((error: unknown) => console.error('filter-bar: save failed', error));
  const save = options.save ?? saveFilterPreferences;
  let pending: PendingUpdate = {};
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = async (): Promise<void> => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    const update = pending;
    pending = {};
    if (Object.keys(update).length === 0) return;
    try {
      await save(update);
    } catch (error) {
      onError(error);
    }
  };

  return {
    queue(update: FilterPreferenceUpdate): void {
      pending = { ...pending, ...update };
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => void flush(), delayMs);
    },
    flush,
    cancel(): void {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      pending = {};
    },
  };
}
