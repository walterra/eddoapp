/**
 * Column configuration persistence for the ordito table view.
 *
 * The React app persists its selected columns through the user profile
 * preferences (`tableColumns`, see hooks/use_view_preferences.ts). This
 * module reaches the same endpoints with apiRequest: GET /api/users/profile
 * reads the persisted list, PUT /api/users/preferences writes it. The
 * values are ordito column ids of the table view.
 */

import { apiRequest } from '../../../api/http';

/** Preferences fragment returned by GET /api/users/profile. */
interface ProfilePreferencesResponse {
  readonly preferences?: { readonly tableColumns?: readonly string[] };
}

/** Empty preferences write response. */
type PreferencesResponse = unknown;

/**
 * Reads the persisted column configuration.
 *
 * @return the stored column ids, or null when none are stored
 */
export async function fetchTableColumnIds(): Promise<readonly string[] | null> {
  const profile = await apiRequest<ProfilePreferencesResponse>('/api/users/profile');
  return profile.preferences?.tableColumns ?? null;
}

/**
 * Persists the visible column configuration.
 *
 * @param columnIds visible ordito column ids, in display order
 */
export async function saveTableColumnIds(columnIds: readonly string[]): Promise<void> {
  await apiRequest<PreferencesResponse>('/api/users/preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tableColumns: columnIds }),
  });
}
