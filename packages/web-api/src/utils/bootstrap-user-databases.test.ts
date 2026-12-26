/**
 * Unit tests for the startup user database bootstrap pass.
 * Uses injected dependencies; the registry-backed default path is covered
 * with mocked @eddo/core-server and setup-user-db modules.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const setupSpy = vi.fn<(username: string) => Promise<void>>().mockResolvedValue(undefined);

vi.mock('./setup-user-db', () => ({
  setupUserDatabase: (username: string) => setupSpy(username),
}));

const registryList = vi.fn();
vi.mock('@eddo/core-server', () => ({
  createEnv: () => ({ COUCHDB_URL: 'http://couch.test:5984' }),
  createUserRegistry: () => ({ list: registryList }),
}));

import { createBootstrapUserDatabases } from './bootstrap-user-databases';

function userEntry(username: string, status: 'active' | 'suspended') {
  return {
    _id: `user-${username}`,
    username,
    email: `${username}@example.com`,
    password_hash: 'hash',
    database_name: `eddo_${username}`,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    permissions: ['read', 'write'],
    status,
    version: 'alpha3',
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  setupSpy.mockResolvedValue(undefined);
});

describe('createBootstrapUserDatabases', () => {
  it('runs setup sequentially for every user and reports the summary', async () => {
    const order: string[] = [];
    const start = createBootstrapUserDatabases({
      listActiveUsers: async () => [userEntry('alice', 'active'), userEntry('bob', 'active')],
      setupUserDatabase: async (username) => {
        order.push(`start:${username}`);
        await Promise.resolve();
        order.push(`end:${username}`);
      },
    });

    const result = await start();

    expect(result).toEqual({ total: 2, succeeded: 2, failed: 0 });
    expect(order).toEqual(['start:alice', 'end:alice', 'start:bob', 'end:bob']);
  });

  it('continues after a per-user failure', async () => {
    const start = createBootstrapUserDatabases({
      listActiveUsers: async () => [userEntry('alice', 'active'), userEntry('bob', 'active')],
      setupUserDatabase: async (username) => {
        if (username === 'alice') throw new Error('boom');
      },
    });

    const result = await start();

    expect(result).toEqual({ total: 2, succeeded: 1, failed: 1 });
    expect(setupSpy).not.toHaveBeenCalled();
  });

  it('uses the registry and setupUserDatabase by default, filtering active users', async () => {
    registryList.mockResolvedValue([userEntry('alice', 'active'), userEntry('carol', 'suspended')]);

    const start = createBootstrapUserDatabases();
    const result = await start();

    expect(result).toEqual({ total: 1, succeeded: 1, failed: 0 });
    expect(setupSpy).toHaveBeenCalledTimes(1);
    expect(setupSpy).toHaveBeenCalledWith('alice');
  });
});
