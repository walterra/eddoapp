/**
 * Module bridge that carries host settings from the React shell (eddo.tsx)
 * into the ordito islands.
 *
 * The host publishes settings through `setOrditoIslandSettings` right before
 * it mounts an island marker (the marker component does this in its mount
 * effect, so the publish always precedes the island's loader). Island loaders
 * await `whenOrditoIslandSettings()` before importing their view chunk, which
 * keeps the view out of the initial bundle and guarantees it mounts with the
 * host's timezone and range instead of system defaults.
 *
 * Settings are a snapshot: an island reads them once at mount. The host
 * re-keys its marker elements when a setting changes, which remounts the
 * island with the new snapshot.
 */

import type { TimeRangeSelection } from './board/time_range';

/** Time-range selection as the host stores it (React `TimeRange` shape). */
export interface HostTimeRange {
  /** Selected period; host names carry a `current-` prefix. */
  readonly type:
    'current-day' | 'current-week' | 'current-month' | 'current-year' | 'all-time' | 'custom';
  /** Custom range start (YYYY-MM-DD); only for `custom`. */
  readonly startDate?: string;
  /** Custom range end (YYYY-MM-DD); only for `custom`. */
  readonly endDate?: string;
}

/** Host settings an ordito island mounts with. */
export interface OrditoIslandSettings {
  /** Reference date the period derives from and "Today" re-selects. */
  readonly now: Date;
  /** Host time-range selection; islands derive their query range from it. */
  readonly selectedTimeRange: HostTimeRange;
  /** IANA timezone from the user profile. */
  readonly timeZone: string;
}

/** Host period names mapped onto the board's period type. */
const HOST_PERIODS: Record<HostTimeRange['type'], TimeRangeSelection['type']> = {
  'all-time': 'all-time',
  'current-day': 'day',
  'current-month': 'month',
  'current-week': 'week',
  'current-year': 'year',
  custom: 'custom',
};

/** Maps a host `TimeRange` onto the ordito board's selection type. */
export function toTimeRangeSelection(range: HostTimeRange): TimeRangeSelection {
  return {
    endDate: range.endDate,
    startDate: range.startDate,
    type: HOST_PERIODS[range.type],
  };
}

let latest: OrditoIslandSettings | undefined;

let publishReady: (settings: OrditoIslandSettings) => void = () => {};
const firstPublish = new Promise<OrditoIslandSettings>((resolve) => {
  publishReady = resolve;
});

/** Publishes a settings snapshot for island loaders to read. */
export function setOrditoIslandSettings(settings: OrditoIslandSettings): void {
  latest = settings;
  publishReady(settings);
}

/**
 * Resolves with the latest settings snapshot, awaiting the first publish when
 * the host has not published yet.
 *
 * @return promise resolving with the settings an island should mount with
 */
export function whenOrditoIslandSettings(): Promise<OrditoIslandSettings> {
  return latest === undefined ? firstPublish : Promise.resolve(latest);
}

/**
 * Reads the latest settings snapshot without waiting; resolves null before
 * the host publishes.
 *
 * @return the latest settings snapshot, or undefined
 */
export function peekOrditoIslandSettings(): OrditoIslandSettings | undefined {
  return latest;
}
