/**
 * React-facing bridge for the ordito auth state.
 *
 * Mirrors the auth_state singleton's signals into React render state with
 * useOrditoSignal (the established kernel-subscription idiom), so hooks and
 * components that used to consume the AuthProvider context keep the same
 * shape. Tests mock this module; production code shares the one singleton.
 */

import { useOrditoSignal } from '../../../ordito_react';

import { authState, type AuthToken } from './auth_state';

/** Auth state view shaped like the old AuthProvider context value. */
export interface AuthStateView {
  /** Current token, or null when signed out. */
  authToken: AuthToken | null;
  /** Token username, or undefined when signed out. */
  username: string | undefined;
  /** True when a token is present. */
  isAuthenticated: boolean;
  /** True while a login/register request is in flight. */
  isAuthenticating: boolean;
  /** Clears the token, the stored entry and the telemetry user. */
  logout: () => void;
}

/**
 * Mirrors the auth_state singleton into the calling component.
 *
 * @return the auth state view (token, username, flags, logout)
 */
export function useAuthState(): AuthStateView {
  const token = useOrditoSignal(authState.token);
  const isAuthenticating = useOrditoSignal(authState.isAuthenticating);
  return {
    authToken: token,
    username: token?.username,
    isAuthenticated: token !== null,
    isAuthenticating,
    logout: authState.logout,
  };
}
