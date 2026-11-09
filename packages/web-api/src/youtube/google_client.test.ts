import { OAuth2Client } from 'google-auth-library';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createYoutubeGoogleClient,
  parseYoutubeGrant,
  YOUTUBE_ACTIVITY_SCOPE,
} from './google_client';

const config = {
  clientId: 'youtube-client',
  clientSecret: 'secret',
  redirectUri: 'https://eddo.test/api/youtube/oauth/callback',
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('YouTube Google client', () => {
  it('uses only Data Portability scope, state, offline consent, and PKCE', () => {
    const url = new URL(createYoutubeGoogleClient(config).authorizationUrl('state', 'challenge'));
    expect(url.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      state: 'state',
      scope: YOUTUBE_ACTIVITY_SCOPE,
      include_granted_scopes: 'false',
      access_type: 'offline',
      prompt: 'consent',
      code_challenge: 'challenge',
      code_challenge_method: 'S256',
    });
  });

  it('exchanges a code using its verifier without contacting Google', async () => {
    const getToken = vi.spyOn(OAuth2Client.prototype, 'getToken').mockImplementation(async () => ({
      tokens: { refresh_token: 'refresh', scope: YOUTUBE_ACTIVITY_SCOPE },
      res: null,
    }));
    expect(await createYoutubeGoogleClient(config).exchange('code', 'verifier')).toEqual({
      refreshToken: 'refresh',
    });
    expect(getToken).toHaveBeenCalledWith({ code: 'code', codeVerifier: 'verifier' });
  });

  it('preserves reported consent expiration without inventing one', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    expect(
      parseYoutubeGrant({
        refresh_token: 'refresh',
        scope: YOUTUBE_ACTIVITY_SCOPE,
        refresh_token_expires_in: 3600,
      }),
    ).toEqual({ refreshToken: 'refresh', consentExpiresAt: '1970-01-01T01:00:01.000Z' });
    expect(parseYoutubeGrant({ refresh_token: 'refresh', scope: YOUTUBE_ACTIVITY_SCOPE })).toEqual({
      refreshToken: 'refresh',
    });
  });

  it.each([
    {},
    { refresh_token: 'refresh', scope: 'email' },
    { refresh_token: 'refresh', scope: `${YOUTUBE_ACTIVITY_SCOPE} email` },
    { refresh_token: 'refresh', scope: YOUTUBE_ACTIVITY_SCOPE, refresh_token_expires_in: -1 },
    { scope: YOUTUBE_ACTIVITY_SCOPE },
  ])('rejects missing or mixed-scope grants', (grant) => {
    expect(() => parseYoutubeGrant(grant)).toThrow();
  });

  it('revokes through a form body rather than exposing tokens in URLs', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    await createYoutubeGoogleClient(config).revoke('private-token');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://oauth2.googleapis.com/revoke',
      expect.objectContaining({
        method: 'POST',
        body: expect.any(URLSearchParams),
      }),
    );
    expect(fetchMock.mock.calls[0]?.[0]).not.toContain('private-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500 })),
    );
    await expect(createYoutubeGoogleClient(config).revoke('private-token')).rejects.toThrow(
      'revocation failed',
    );
  });

  it('constructs the official typed Data Portability client', () => {
    const archives = createYoutubeGoogleClient(config).archives('refresh');
    expect(archives.portabilityArchive.initiate).toBeTypeOf('function');
    expect(archives.archiveJobs.getPortabilityArchiveState).toBeTypeOf('function');
  });
});
