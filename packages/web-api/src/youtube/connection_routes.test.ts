import { describe, expect, it, vi } from 'vitest';

import {
  createYoutubeCallbackRoutes,
  createYoutubeConnectionRoutes,
  type YoutubeRouteOptions,
} from './connection_routes';
import { connectionError, type YoutubeConnectionService } from './connection_service';

function fixture() {
  const service: YoutubeConnectionService = {
    status: vi.fn<YoutubeConnectionService['status']>(async () => ({
      configured: true,
      connected: false,
      expired: false,
      importsEnabled: false,
    })),
    connect: vi.fn(async () => 'https://accounts.google.com/o/oauth2/v2/auth?state=random-state'),
    finish: vi.fn(async () => undefined),
    cancel: vi.fn(),
    disconnect: vi.fn(async () => undefined),
  };
  const options: YoutubeRouteOptions = {
    service,
    secureCookies: true,
    authorize: vi.fn(async (header) => (header === 'Bearer valid' ? 'alice' : null)),
  };
  return {
    service,
    app: createYoutubeConnectionRoutes(options),
    callback: createYoutubeCallbackRoutes(options),
  };
}
const headers = { Authorization: 'Bearer valid' };

describe('YouTube connection routes', () => {
  it.each([
    ['GET', '/status'],
    ['POST', '/connect'],
    ['DELETE', '/connection'],
  ])('requires header authentication for %s %s', async (method, path) => {
    const test = fixture();
    const response = await test.app.request(path, { method });
    expect(response.status).toBe(401);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(test.service.connect).not.toHaveBeenCalled();
    expect(test.service.disconnect).not.toHaveBeenCalled();
  });

  it('rejects query-string tokens even with valid header authentication', async () => {
    const test = fixture();
    expect((await test.app.request('/status?token=secret', { headers })).status).toBe(401);
  });

  it('returns connection status only for the authenticated account', async () => {
    const test = fixture();
    const response = await test.app.request('/status?username=bob', { headers });
    expect(response.status).toBe(200);
    expect(test.service.status).toHaveBeenCalledWith('alice');
    expect(await response.json()).toMatchObject({ importsEnabled: false });
  });

  it('sets an HTTP-only browser-bound consent cookie', async () => {
    const test = fixture();
    const response = await test.app.request('/connect', {
      method: 'POST',
      headers,
      body: JSON.stringify({ username: 'bob' }),
    });
    expect(response.status).toBe(200);
    expect(test.service.connect).toHaveBeenCalledWith('alice');
    expect(response.headers.get('set-cookie')).toContain('eddo_youtube_consent=random-state');
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
    expect(response.headers.get('set-cookie')).toContain('Secure');
    expect(response.headers.get('set-cookie')).toContain('SameSite=Lax');
    expect(response.headers.get('set-cookie')).toContain('Path=/api/youtube/oauth/callback');
  });

  it('handles callbacks without bearer credentials and clears the bound cookie', async () => {
    const test = fixture();
    const response = await test.callback.request('/callback?state=random-state&code=private-code', {
      headers: { Cookie: 'eddo_youtube_consent=random-state' },
    });
    expect(response.status).toBe(200);
    expect(test.service.finish).toHaveBeenCalledWith(
      'random-state',
      'random-state',
      'private-code',
    );
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(await response.text()).not.toContain('private-code');
  });

  it('consumes denied callbacks without reflecting provider errors', async () => {
    const test = fixture();
    const response = await test.callback.request(
      '/callback?state=random-state&error=private-provider-error',
      { headers: { Cookie: 'eddo_youtube_consent=random-state' } },
    );
    expect(response.status).toBe(400);
    expect(test.service.cancel).toHaveBeenCalledWith('random-state', 'random-state');
    expect(test.service.finish).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain('private-provider-error');
  });

  it('rejects malformed callbacks', async () => {
    const test = fixture();
    expect((await test.callback.request('/callback?code=private-code')).status).toBe(400);
    expect(test.service.finish).not.toHaveBeenCalled();
  });

  it('forwards missing browser binding to the service and preserves unrelated cookies', async () => {
    const test = fixture();
    vi.mocked(test.service.finish).mockRejectedValue(connectionError(400, 'Connection expired'));
    const response = await test.callback.request('/callback?state=other-state&code=private-code', {
      headers: { Cookie: 'eddo_youtube_consent=random-state' },
    });
    expect(response.status).toBe(400);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('redacts provider and storage errors', async () => {
    const test = fixture();
    vi.mocked(test.service.connect).mockRejectedValue(new Error('private-token'));
    const response = await test.app.request('/connect', { method: 'POST', headers });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('private-token');
  });

  it('disconnects only the authenticated account', async () => {
    const test = fixture();
    const response = await test.app.request('/connection', { method: 'DELETE', headers });
    expect(response.status).toBe(200);
    expect(test.service.disconnect).toHaveBeenCalledWith('alice');
  });
});
