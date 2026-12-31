/**
 * Tests for the client auth gate: the ordito auth view renders while no
 * token is present, the authenticated app renders once a valid stored
 * token hydrates, and an invalid stored token falls back to the auth view.
 * The client module bootstraps on import, so each scenario resets the
 * module registry and imports a fresh copy.
 */

import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./telemetry', () => ({
  initTelemetry: vi.fn(),
  setTelemetryUser: vi.fn(),
  clearTelemetryUser: vi.fn(),
}));

vi.mock('./eddo', () => ({
  Eddo: () => <div data-testid="eddo-app" />,
}));

vi.mock('./ordito/views/auth/auth_view', () => ({
  mountAuthView: vi.fn(() => () => undefined),
}));

vi.mock('@eddo/core-client', () => ({
  isTokenExpired: vi.fn(() => false),
}));

/** Fresh #root and module registry, then a fresh client bootstrap. */
async function bootstrapClient(): Promise<void> {
  document.body.innerHTML = '<div id="root"></div>';
  vi.resetModules();
  await act(async () => {
    await import('./client');
  });
}

/** Whether the authenticated app rendered. */
function authenticatedAppVisible(): boolean {
  return document.querySelector('[data-testid="eddo-app"]') !== null;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('client auth gate', () => {
  it('mounts the ordito auth view while unauthenticated', async () => {
    await bootstrapClient();

    const authView = await import('./ordito/views/auth/auth_view');
    expect(authView.mountAuthView).toHaveBeenCalled();
    expect(authenticatedAppVisible()).toBe(false);
  });

  it('renders the authenticated app for a valid stored token', async () => {
    localStorage.setItem(
      'authToken',
      JSON.stringify({ token: 'jwt-token', username: 'alice', expiresIn: '7d' }),
    );

    await bootstrapClient();
    await act(async () => {
      await Promise.resolve();
    });

    expect(authenticatedAppVisible()).toBe(true);
  });

  it('drops an expired stored token and shows the auth view', async () => {
    const coreClient = await import('@eddo/core-client');
    vi.mocked(coreClient.isTokenExpired).mockReturnValue(true);
    localStorage.setItem(
      'authToken',
      JSON.stringify({ token: 'jwt-token', username: 'alice', expiresIn: '7d' }),
    );
    const consoleSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await bootstrapClient();
    await act(async () => {
      await Promise.resolve();
    });

    expect(authenticatedAppVisible()).toBe(false);
    expect(localStorage.getItem('authToken')).toBeNull();
    consoleSpy.mockRestore();
  });
});
