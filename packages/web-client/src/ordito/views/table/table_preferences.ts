/**
 * Column configuration persistence for the ordito table view.
 *
 * The React app persists its selected columns through the user profile
 * preferences (`tableColumns`, see hooks/use_view_preferences.ts). This
 * module reaches the same endpoints with apiRequest: GET /api/users/profile
 * reads the persisted values, PUT /api/users/preferences writes them. The
 * values are ordito column ids of the table view; `tableColumnSizes`
 * carries per-column widths in px.
 *
 * Caveat: web-api's updatePreferencesSchema currently discards undeclared
 * keys, so width persistence is inert until the server declares
 * `tableColumnSizes`; reads return null and the view keeps its defaults.
 */

import { apiRequest } from '../../../api/http';
import { serializeTableColumnIds } from './table_columns';

/** Persisted per-column widths: column id -> width in pixels. */
export type TableColumnSizes = Readonly<Record<string, number>>;

/** Preferences fragment returned by GET /api/users/profile. */
interface ProfilePreferencesResponse {
  readonly preferences?: {
    readonly tableColumns?: readonly string[];
    readonly tableColumnSizes?: TableColumnSizes;
  };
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
    body: JSON.stringify({ tableColumns: serializeTableColumnIds(columnIds) }),
  });
}

/**
 * Reads the persisted column widths.
 *
 * @return the stored column id -> width map, or null when none are stored
 */
export async function fetchTableColumnSizes(): Promise<TableColumnSizes | null> {
  const profile = await apiRequest<ProfilePreferencesResponse>('/api/users/profile');
  return profile.preferences?.tableColumnSizes ?? null;
}

/**
 * Persists the column width configuration.
 *
 * @param sizes column id -> width in pixels overrides
 */
export async function saveTableColumnSizes(sizes: TableColumnSizes): Promise<void> {
  await apiRequest<PreferencesResponse>('/api/users/preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tableColumnSizes: sizes }),
  });
}
