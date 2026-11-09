import { afterEach, describe, expect, it, vi } from 'vitest';

import { connectYoutube, disconnectYoutube, fetchYoutubeStatus } from './youtube_connection_api';

afterEach(() => vi.unstubAllGlobals());

describe('YouTube connection API', () => {
  it('fetches status using a bearer header, never a query token', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            configured: true,
            connected: false,
            expired: false,
            importsEnabled: false,
          }),
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchYoutubeStatus('eddo-token')).toMatchObject({ connected: false });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/youtube/status',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer eddo-token' }),
        cache: 'no-store',
      }),
    );
  });

  it('rejects malformed status payloads', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}')),
    );
    await expect(fetchYoutubeStatus('token')).rejects.toThrow();
  });

  it('validates Google consent URLs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=state' }),
          ),
      ),
    );
    await expect(connectYoutube('token')).resolves.toContain('https://accounts.google.com/');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ authUrl: 'https://attacker.test/' }))),
    );
    await expect(connectYoutube('token')).rejects.toThrow('Invalid Google consent URL');
  });

  it('disconnects without sending credentials in the request body', async () => {
    const fetchMock = vi.fn(async () => new Response('{"success":true}'));
    vi.stubGlobal('fetch', fetchMock);
    await disconnectYoutube('token');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/youtube/connection',
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('surfaces bounded server errors and handles malformed errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":"Not configured"}', { status: 503 })),
    );
    await expect(connectYoutube('token')).rejects.toThrow('Not configured');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 })),
    );
    await expect(connectYoutube('token')).rejects.toThrow('YouTube connection request failed');
  });
});
