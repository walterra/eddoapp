/**
 * Tests for the auth state: token round-trip through localStorage, expiry
 * semantics, login/register success and failure paths against a mocked
 * fetch, logout, and the expiry-check interval.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AuthState, createAuthState } from './auth_state';

const isTokenExpiredMock = vi.hoisted(() => vi.fn<() => boolean>(() => false));

vi.mock('@eddo/core-client', () => ({
  isTokenExpired: isTokenExpiredMock,
}));

const telemetryMock = vi.hoisted(() => ({
  setTelemetryUser: vi.fn(),
  clearTelemetryUser: vi.fn(),
}));

vi.mock('../../../telemetry', () => ({
  setTelemetryUser: telemetryMock.setTelemetryUser,
  clearTelemetryUser: telemetryMock.clearTelemetryUser,
}));

const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: vi.fn((key: string) => localStorageMock.store[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageMock.store[key] = value;
  }),
  removeItem: vi.fn((key: string) => {
    delete localStorageMock.store[key];
  }),
  clear: vi.fn(() => {
    localStorageMock.store = {};
  }),
};

Object.defineProperty(window, 'localStorage', { value: localStorageMock });

const mockFetch = vi.fn();
global.fetch = mockFetch;

const tokenFixture = { token: 'test-token', username: 'testuser', expiresIn: '7d' };

function jsonResponse(body: unknown, ok = true): Response {
  return new Response(JSON.stringify(body), {
    status: ok ? 200 : 401,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('auth state', () => {
  let state: AuthState;

  beforeEach(() => {
    vi.clearAllMocks();
    isTokenExpiredMock.mockReturnValue(false);
    localStorageMock.clear();
    state = createAuthState();
  });

  afterEach(() => {
    state.dispose();
    vi.useRealTimers();
  });

  describe('token round-trip', () => {
    it('persists the login token to the signal and localStorage', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(tokenFixture));

      const result = await state.login('testuser', 'password');

      expect(result).toBe(true);
      expect(state.token.peek()).toEqual(tokenFixture);
      expect(state.isAuthenticated.peek()).toBe(true);
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'authToken',
        JSON.stringify(tokenFixture),
      );
    });

    it('hydrates a valid stored token', () => {
      localStorageMock.store.authToken = JSON.stringify(tokenFixture);

      state.hydrate();

      expect(state.token.peek()).toEqual(tokenFixture);
      expect(state.isAuthenticated.peek()).toBe(true);
    });

    it('removes an expired stored token during hydration', () => {
      isTokenExpiredMock.mockReturnValue(true);
      localStorageMock.store.authToken = JSON.stringify(tokenFixture);
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      state.hydrate();

      expect(state.token.peek()).toBeNull();
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('authToken');
      consoleSpy.mockRestore();
    });

    it('removes an unparsable stored token during hydration', () => {
      localStorageMock.store.authToken = 'invalid-json';
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      state.hydrate();

      expect(state.token.peek()).toBeNull();
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('authToken');
      consoleSpy.mockRestore();
    });

    it('sets the telemetry user for the token username', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(tokenFixture));

      await state.login('testuser', 'password');

      expect(telemetryMock.setTelemetryUser).toHaveBeenCalledWith('testuser');
    });
  });

  describe('login', () => {
    it('posts the AuthProvider payload to /auth/login', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(tokenFixture));

      await state.login('testuser', 'password', true);

      expect(mockFetch).toHaveBeenCalledWith('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'testuser', password: 'password', rememberMe: true }),
      });
    });

    it('defaults rememberMe to false', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(tokenFixture));

      await state.login('testuser', 'password');

      expect(mockFetch).toHaveBeenCalledWith('/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'testuser', password: 'password', rememberMe: false }),
      });
    });

    it('returns false and keeps the token empty on a rejected login', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({}, false));

      const result = await state.login('testuser', 'wrongpassword');

      expect(result).toBe(false);
      expect(state.token.peek()).toBeNull();
    });

    it('returns false on a network error', async () => {
      mockFetch.mockRejectedValueOnce(new Error('offline'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await state.login('testuser', 'password');

      expect(result).toBe(false);
      consoleSpy.mockRestore();
    });

    it('toggles isAuthenticating around the request', async () => {
      let resolveFetch: (response: Response) => void = () => undefined;
      mockFetch.mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      );

      const pending = state.login('testuser', 'password');
      await Promise.resolve();
      expect(state.isAuthenticating.peek()).toBe(true);
      resolveFetch(jsonResponse(tokenFixture));
      await pending;

      expect(state.isAuthenticating.peek()).toBe(false);
    });
  });

  describe('register', () => {
    it('posts the payload to /auth/register and persists the token', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(tokenFixture));

      const result = await state.register('newuser', 'test@example.com', 'password', 42);

      expect(result).toEqual({ success: true });
      expect(mockFetch).toHaveBeenCalledWith('/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'newuser',
          email: 'test@example.com',
          password: 'password',
          telegramId: 42,
        }),
      });
      expect(state.token.peek()).toEqual(tokenFixture);
    });

    it('surfaces the server error message on failure', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({ error: 'Username already exists' }, false));

      const result = await state.register('existinguser', 'test@example.com', 'password');

      expect(result).toEqual({ success: false, error: 'Username already exists' });
      expect(state.token.peek()).toBeNull();
    });

    it('falls back to "Registration failed" without a server message', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse({}, false));

      const result = await state.register('existinguser', 'test@example.com', 'password');

      expect(result).toEqual({ success: false, error: 'Registration failed' });
    });

    it('reports a network error as "Network error occurred"', async () => {
      mockFetch.mockRejectedValueOnce(new Error('offline'));
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      const result = await state.register('newuser', 'test@example.com', 'password');

      expect(result).toEqual({ success: false, error: 'Network error occurred' });
      consoleSpy.mockRestore();
    });
  });

  describe('logout', () => {
    it('clears the token, the stored entry and the telemetry user', async () => {
      mockFetch.mockResolvedValueOnce(jsonResponse(tokenFixture));
      await state.login('testuser', 'password');

      state.logout();

      expect(state.token.peek()).toBeNull();
      expect(state.isAuthenticated.peek()).toBe(false);
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('authToken');
      expect(telemetryMock.clearTelemetryUser).toHaveBeenCalled();
    });
  });

  describe('token expiry', () => {
    it('checkTokenExpiration logs out an expired token', () => {
      localStorageMock.store.authToken = JSON.stringify(tokenFixture);
      state.hydrate();
      isTokenExpiredMock.mockReturnValue(true);
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const loggedOut = state.checkTokenExpiration();

      expect(loggedOut).toBe(true);
      expect(state.token.peek()).toBeNull();
      consoleSpy.mockRestore();
    });

    it('logs out automatically when the interval sees an expired token', async () => {
      vi.useFakeTimers();
      mockFetch.mockResolvedValueOnce(jsonResponse(tokenFixture));
      await state.login('testuser', 'password');
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      isTokenExpiredMock.mockReturnValue(true);

      vi.advanceTimersByTime(60_000);

      expect(state.token.peek()).toBeNull();
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('authToken');
      consoleSpy.mockRestore();
    });

    it('keeps a valid token across the interval', async () => {
      vi.useFakeTimers();
      mockFetch.mockResolvedValueOnce(jsonResponse(tokenFixture));
      await state.login('testuser', 'password');

      vi.advanceTimersByTime(180_000);

      expect(state.token.peek()).toEqual(tokenFixture);
    });
  });
});
