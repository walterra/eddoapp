import { createDefaultUserPreferences, type UserRegistryEntry } from '@eddo/core-shared';
import { describe, expect, it, vi } from 'vitest';

import { createSafePreferences, createSafeProfile } from '../routes/users-helpers';
import { createYoutubeConnectionService, type ConnectionDependencies } from './connection_service';
import type { YoutubeGrant } from './google_client';
import { createTokenCipher } from './token_cipher';

const cipher = createTokenCipher(Buffer.alloc(32, 1).toString('base64'));

function fixture() {
  let now = Date.parse('2026-11-08T12:00:00Z');
  const user: UserRegistryEntry = {
    _id: 'user_alice',
    _rev: '1-rev',
    username: 'alice',
    email: 'alice@example.test',
    password_hash: 'hash',
    database_name: 'eddo_user_alice',
    status: 'active',
    permissions: ['read', 'write'],
    created_at: new Date(now).toISOString(),
    updated_at: new Date(now).toISOString(),
    preferences: createDefaultUserPreferences(),
    version: 'alpha2',
  };
  const findUser = vi.fn<ConnectionDependencies['findUser']>(async () => ({ ...user }));
  const save = vi.fn(
    async (_user: UserRegistryEntry, connection: UserRegistryEntry['youtubeHistoryOAuth']) => {
      user.youtubeHistoryOAuth = connection;
    },
  );
  const exchange = vi.fn(async () => ({ refreshToken: 'private-token' }));
  const revoke = vi.fn(async () => undefined);
  const deps: ConnectionDependencies = {
    findUser,
    save,
    cipher,
    now: () => now,
    google: {
      authorizationUrl: (state, challenge) =>
        `https://accounts.google.com/o/oauth2/v2/auth?state=${state}&code_challenge=${challenge}`,
      exchange,
      revoke,
      archives: vi.fn(),
    },
  };
  const service = createYoutubeConnectionService(deps);
  return {
    user,
    service,
    deps,
    findUser,
    save,
    exchange,
    revoke,
    advance: () => {
      now += 600_001;
    },
  };
}

async function begin(test: ReturnType<typeof fixture>): Promise<string> {
  return new URL(await test.service.connect('alice')).searchParams.get('state')!;
}

describe('YouTube connection service', () => {
  it('stores encrypted account-bound credentials and exposes only connection status', async () => {
    const test = fixture();
    const state = await begin(test);
    await test.service.finish(state, state, 'code');
    expect(test.exchange).toHaveBeenCalledWith('code', expect.stringMatching(/^[\w-]{43}$/));
    expect(test.user.youtubeHistoryOAuth?.encryptedRefreshToken).not.toContain('private-token');
    expect(cipher.decrypt(test.user.youtubeHistoryOAuth!.encryptedRefreshToken, 'user_alice')).toBe(
      'private-token',
    );
    expect(await test.service.status('alice')).toMatchObject({
      configured: true,
      connected: true,
      expired: false,
      importsEnabled: false,
    });
    expect(JSON.stringify(await test.service.status('alice'))).not.toContain('Token');
    expect(createSafeProfile(test.user)).not.toHaveProperty('youtubeHistoryOAuth');
    expect(createSafePreferences(test.user)).not.toHaveProperty('youtubeHistoryOAuth');
    await expect(test.service.finish(state, state, 'code')).rejects.toMatchObject({ status: 400 });
  });

  it('requires browser binding without consuming another browser consent', async () => {
    const test = fixture();
    const state = await begin(test);
    await expect(test.service.finish(state, 'wrong-browser', 'code')).rejects.toMatchObject({
      status: 400,
    });
    expect(test.exchange).not.toHaveBeenCalled();
    await test.service.finish(state, state, 'code');
  });

  it('expires consent and replaces older consent attempts', async () => {
    const test = fixture();
    const oldState = await begin(test);
    const state = await begin(test);
    expect(state).not.toBe(oldState);
    await expect(test.service.finish(oldState, oldState, 'code')).rejects.toMatchObject({
      status: 400,
    });
    test.advance();
    await expect(test.service.finish(state, state, 'code')).rejects.toMatchObject({ status: 400 });
    expect(test.exchange).not.toHaveBeenCalled();
  });

  it('consumes denied consent without connecting', async () => {
    const test = fixture();
    const state = await begin(test);
    test.service.cancel(state, state);
    await expect(test.service.finish(state, state, 'code')).rejects.toMatchObject({ status: 400 });
    expect(test.save).not.toHaveBeenCalled();
  });

  it('revalidates account status before exchanging codes', async () => {
    const test = fixture();
    const state = await begin(test);
    test.user.status = 'suspended';
    await expect(test.service.finish(state, state, 'code')).rejects.toMatchObject({ status: 403 });
    expect(test.exchange).not.toHaveBeenCalled();
  });

  it('rejects missing accounts and unconfigured deployments', async () => {
    const test = fixture();
    const unavailable = createYoutubeConnectionService({
      findUser: test.findUser,
      save: test.save,
    });
    expect(await unavailable.status('alice')).toMatchObject({ configured: false });
    await expect(unavailable.connect('alice')).rejects.toMatchObject({ status: 503 });
    test.findUser.mockResolvedValueOnce(null);
    await expect(test.service.status('alice')).rejects.toMatchObject({ status: 404 });
  });

  it('reports expiration without deleting archives or enabling imports', async () => {
    const test = fixture();
    test.user.youtubeHistoryOAuth = {
      encryptedRefreshToken: cipher.encrypt('refresh', test.user._id),
      connectedAt: '2026-11-01T00:00:00Z',
      consentExpiresAt: '2026-11-07T00:00:00Z',
    };
    expect(await test.service.status('alice')).toMatchObject({
      connected: true,
      expired: true,
      importsEnabled: false,
    });
    await test.service.disconnect('alice');
    expect(test.user.youtubeHistoryOAuth).toBeNull();
    expect(test.revoke).toHaveBeenCalledWith('refresh');
    expect(test.user.preferences).toEqual(createDefaultUserPreferences());
  });

  it('disconnects locally even if revocation fails', async () => {
    const test = fixture();
    const state = await begin(test);
    await test.service.finish(state, state, 'code');
    test.revoke.mockRejectedValueOnce(new Error('provider-secret'));
    await expect(test.service.disconnect('alice')).rejects.toMatchObject({
      status: 503,
      message: expect.not.stringContaining('provider-secret'),
    });
    expect(test.user.youtubeHistoryOAuth).toBeNull();
  });

  it('cancels an in-flight exchange when disconnected', async () => {
    const test = fixture();
    const state = await begin(test);
    let resolveGrant: (grant: YoutubeGrant) => void = () => undefined;
    let signalStarted = (): void => undefined;
    const started = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });
    test.exchange.mockImplementationOnce(() => {
      signalStarted();
      return new Promise((resolve) => {
        resolveGrant = resolve;
      });
    });
    const finish = test.service.finish(state, state, 'code');
    await started;
    await test.service.disconnect('alice');
    resolveGrant({ refreshToken: 'private-token' });
    await expect(finish).rejects.toMatchObject({ status: 409 });
    expect(test.user.youtubeHistoryOAuth).toBeNull();
  });
});
