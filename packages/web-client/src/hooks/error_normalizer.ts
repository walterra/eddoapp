/**
 * Error normalization for the React query/mutation views.
 *
 * react-query typed error as Error | null; the ordito ports keep that
 * contract so component call sites keep compiling.
 */

/**
 * Normalizes a thrown or stored error value.
 *
 * @param error unknown value thrown by an API call or resource fetch
 * @return the Error instance, a wrapped Error, or null when unset
 */
export function normalizeError(error: unknown): Error | null {
  if (error === undefined || error === null) return null;
  return error instanceof Error ? error : new Error(String(error));
}
