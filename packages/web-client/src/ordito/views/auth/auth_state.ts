/**
 * Auth state: module-level signals and actions.
 *
 * Port of the React AuthProvider (src/hooks/use_auth.tsx): the JWT lives
 * in localStorage under 'authToken' as JSON ({ token, username, expiresIn }),
 * hydrate() loads and validates it with isTokenExpired, login/register POST
 * to the /auth endpoints and persist the server-issued token in the same
 * format, and a 60s interval logs out an expired token. The telemetry user
 * context follows the token username (set on sign-in, cleared on logout),
 * mirroring the provider's effect.
 */

import { computed, effect, effectScope, signal, type Computed, type Signal } from '@orditojs/core';

import { isTokenExpired } from '@eddo/core-client';

import { clearTelemetryUser, setTelemetryUser } from '../../../telemetry';

/** Server-issued auth token as stored/persisted (AuthProvider format). */
export interface AuthToken {
  token: string;
  username: string;
  expiresIn: string;
}

/** Registration outcome (AuthProvider register contract). */
export interface RegisterResult {
  success: boolean;
  error?: string;
}

/** Signals the /auth fetch helpers write through. */
interface FetchDeps {
  readonly token: Signal<AuthToken | null>;
  readonly isAuthenticating: Signal<boolean>;
}

/** Login request payload (mirrors the AuthProvider's doLogin body). */
interface LoginParams {
  username: string;
  password: string;
  rememberMe: boolean;
}

/** Register request payload (mirrors the AuthProvider's doRegister body). */
interface RegisterParams {
  username: string;
  email: string;
  password: string;
  telegramId?: number;
}

/** Reactive auth state and actions. */
export interface AuthState {
  readonly token: Signal<AuthToken | null>;
  readonly isAuthenticated: Computed<boolean>;
  readonly isAuthenticating: Signal<boolean>;
  /** POSTs /auth/login; true on a persisted token, false otherwise. */
  login(username: string, password: string, rememberMe?: boolean): Promise<boolean>;
  /** POSTs /auth/register; persists the token on success. */
  register(
    username: string,
    email: string,
    password: string,
    telegramId?: number,
  ): Promise<RegisterResult>;
  /** Clears the token, the stored entry and the telemetry user. */
  logout(): void;
  /** Loads and validates the stored token into the signal. */
  hydrate(): void;
  /** Logs out when the token is expired; true when it logged out. */
  checkTokenExpiration(): boolean;
  /** Disposes the telemetry-mirror and expiry-check effects. */
  dispose(): void;
}

/** localStorage key holding the persisted auth token. */
export const TOKEN_STORAGE_KEY = 'authToken';

/** Expiry-check interval, matching the AuthProvider's useTokenExpirationCheck. */
export const EXPIRY_CHECK_INTERVAL_MS = 60_000;

/** Writes the token to the signal and localStorage in the stored JSON format. */
function persistToken(target: Signal<AuthToken | null>, token: AuthToken): void {
  target.set(token);
  localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(token));
}

/**
 * Loads and validates the stored token, mirroring the AuthProvider's
 * loadStoredToken: expired or unparsable entries are removed and rejected.
 *
 * @return the stored token, or null when absent/invalid/expired
 */
function loadStoredToken(): AuthToken | null {
  const stored = localStorage.getItem(TOKEN_STORAGE_KEY);
  if (!stored) return null;
  try {
    const token = JSON.parse(stored) as AuthToken;
    if (isTokenExpired(token.token)) {
      console.warn('Stored token is expired - removing');
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      return null;
    }
    return token;
  } catch (error) {
    console.error('Invalid stored token:', error);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    return null;
  }
}

/** Runs the telemetry mirror and expiry-check interval inside one scope. */
function startAuthEffects(state: {
  readonly token: Signal<AuthToken | null>;
  checkTokenExpiration(): boolean;
  logout(): void;
}): () => void {
  const scope = effectScope();
  scope.run(() => {
    // Telemetry mirror: user context follows the token username.
    effect(() => {
      const name = state.token()?.username;
      if (name) setTelemetryUser(name);
      else clearTelemetryUser();
    });
    // Expiry interval: immediate check per token change, then every 60s.
    effect((onCleanup) => {
      if (!state.token()) return;
      state.checkTokenExpiration();
      const interval = setInterval(state.checkTokenExpiration, EXPIRY_CHECK_INTERVAL_MS);
      onCleanup(() => clearInterval(interval));
    });
  });
  return () => scope.dispose();
}

/** Telemetry-bound login: sets the user context and returns success. */
async function fetchLogin(deps: FetchDeps, params: LoginParams): Promise<boolean> {
  deps.isAuthenticating.set(true);
  try {
    const response = await fetch('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (response.ok) {
      persistToken(deps.token, (await response.json()) as AuthToken);
      return true;
    }
    return false;
  } catch (error) {
    console.error('Auth action error:', error);
    return false;
  } finally {
    deps.isAuthenticating.set(false);
  }
}

/** Telemetry-bound registration: sets the user context and returns the outcome. */
async function fetchRegister(deps: FetchDeps, params: RegisterParams): Promise<RegisterResult> {
  deps.isAuthenticating.set(true);
  try {
    const response = await fetch('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (response.ok) {
      persistToken(deps.token, (await response.json()) as AuthToken);
      return { success: true };
    }
    const errorData = (await response.json()) as { error?: string };
    return { success: false, error: errorData.error || 'Registration failed' };
  } catch (error) {
    console.error('Auth action error:', error);
    return { success: false, error: 'Network error occurred' };
  } finally {
    deps.isAuthenticating.set(false);
  }
}

/**
 * Creates an auth state instance: signals plus bound action closures and
 * the telemetry/expiry effects. Tests create their own instances.
 *
 * @return the reactive auth state
 */
export function createAuthState(): AuthState {
  const token = signal<AuthToken | null>(null);
  const isAuthenticating = signal<boolean>(false);

  const logout = (): void => {
    token.set(null);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    clearTelemetryUser();
  };

  const checkTokenExpiration = (): boolean => {
    const current = token.peek();
    if (current && isTokenExpired(current.token)) {
      console.warn('Authentication token expired - logging out');
      logout();
      return true;
    }
    return false;
  };

  const dispose = startAuthEffects({ token, checkTokenExpiration, logout });

  return {
    token,
    isAuthenticated: computed(() => token() !== null),
    isAuthenticating,
    login: (username, password, rememberMe = false) =>
      fetchLogin({ token, isAuthenticating }, { username, password, rememberMe }),
    register: (username, email, password, telegramId) =>
      fetchRegister({ token, isAuthenticating }, { username, email, password, telegramId }),
    logout,
    hydrate: () => token.set(loadStoredToken()),
    checkTokenExpiration,
    dispose,
  };
}

/** The module-level state singleton shared by the client gate and hooks. */
export const authState: AuthState = createAuthState();
