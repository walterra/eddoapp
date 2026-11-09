import { validateEnv } from '@eddo/core-server';
import { createDefaultUserPreferences, type UserRegistryEntry } from '@eddo/core-shared';
import { OAuth2Client } from 'google-auth-library';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createYoutubeConnectionRuntime } from './connection_runtime';
import { YOUTUBE_ACTIVITY_SCOPE } from './google_client';

const mocks = vi.hoisted(() => ({ findUser: vi.fn(), insert: vi.fn() }));
vi.mock('nano', () => ({ default: () => ({ db: { use: () => ({ insert: mocks.insert }) } }) }));
vi.mock('@eddo/core-server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@eddo/core-server')>()),
  createUserRegistry: () => ({ findByUsername: mocks.findUser }),
}));

const environment = {
  NODE_ENV: 'test',
  COUCHDB_URL: 'http://localhost:5984',
  YOUTUBE_GOOGLE_CLIENT_ID: 'client',
  YOUTUBE_GOOGLE_CLIENT_SECRET: 'secret',
  YOUTUBE_GOOGLE_REDIRECT_URI: 'https://eddo.test/api/youtube/oauth/callback',
  YOUTUBE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 2).toString('base64'),
};

beforeEach(() => {
  const user: UserRegistryEntry = {
    _id: 'user_alice',
    _rev: '4-original',
    username: 'alice',
    email: 'alice@example.test',
    password_hash: 'hash',
    database_name: 'eddo_user_alice',
    permissions: ['read', 'write'],
    status: 'active',
    created_at: '2026-11-08T00:00:00Z',
    updated_at: '2026-11-08T00:00:00Z',
    preferences: createDefaultUserPreferences(),
    version: 'alpha2',
  };
  mocks.findUser.mockResolvedValue(user);
  mocks.insert.mockResolvedValue({ ok: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('YouTube connection runtime', () => {
  it('disables consent when deployment configuration is incomplete', async () => {
    const service = createYoutubeConnectionRuntime(
      validateEnv({ COUCHDB_URL: environment.COUCHDB_URL }),
    );
    expect(await service.status('alice')).toMatchObject({ configured: false });
  });

  it.each([
    'http://public.test/api/youtube/oauth/callback',
    'https://eddo.test/wrong-path',
    'https://eddo.test/api/youtube/oauth/callback?redirect=attacker',
    'https://user:password@eddo.test/api/youtube/oauth/callback',
  ])('rejects unsafe callback configuration %s', (uri) => {
    expect(() =>
      createYoutubeConnectionRuntime(
        validateEnv({ ...environment, YOUTUBE_GOOGLE_REDIRECT_URI: uri }),
      ),
    ).toThrow('redirect URI');
  });

  it('accepts loopback HTTP only outside production', () => {
    const config = {
      ...environment,
      YOUTUBE_GOOGLE_REDIRECT_URI: 'http://localhost:3000/api/youtube/oauth/callback',
    };
    expect(() => createYoutubeConnectionRuntime(validateEnv(config))).not.toThrow();
    expect(() =>
      createYoutubeConnectionRuntime(validateEnv({ ...config, NODE_ENV: 'production' })),
    ).toThrow('redirect URI');
  });

  it('saves ciphertext using the authorized account revision, preserving preferences', async () => {
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockImplementation(async () => ({
      tokens: { refresh_token: 'private-token', scope: YOUTUBE_ACTIVITY_SCOPE },
      res: null,
    }));
    const service = createYoutubeConnectionRuntime(validateEnv(environment));
    const state = new URL(await service.connect('alice')).searchParams.get('state')!;
    await service.finish(state, state, 'code');
    expect(mocks.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: 'user_alice',
        _rev: '4-original',
        preferences: createDefaultUserPreferences(),
        youtubeHistoryOAuth: expect.objectContaining({
          encryptedRefreshToken: expect.stringMatching(/^v1\./),
        }),
      }),
    );
    expect(JSON.stringify(mocks.insert.mock.calls)).not.toContain('private-token');
  });

  it('does not overwrite concurrent account changes', async () => {
    mocks.insert.mockRejectedValueOnce({ statusCode: 409 });
    const service = createYoutubeConnectionRuntime(validateEnv(environment));
    await expect(service.disconnect('alice')).rejects.toMatchObject({ status: 409 });
    expect(mocks.insert).toHaveBeenCalledOnce();
  });
});
