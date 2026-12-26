/**
 * Unit tests for the legacy todo migration pass.
 * Uses an in-memory fake nano scope injected through the factory options;
 * the registry-backed default path is covered with mocked @eddo/core-server.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const registryList = vi.fn();
const registryGetUserDatabase = vi.fn();
vi.mock('@eddo/core-server', () => ({
  createEnv: () => ({ COUCHDB_URL: 'http://couch.test:5984' }),
  createUserRegistry: () => ({ list: registryList, getUserDatabase: registryGetUserDatabase }),
}));

import type {
  BulkDocResult,
  LegacyTodoDatabase,
  LegacyTodoFindRequest,
} from './migrate-legacy-todos';
import { createMigrateLegacyTodos } from './migrate-legacy-todos';

const LEGACY_VERSIONS = ['alpha1', 'alpha2', 'alpha3'];

interface FakeDoc {
  _id: string;
  _rev: string;
  version: string;
  title?: string;
  due?: string;
}

interface FakeDb {
  db: LegacyTodoDatabase;
  docs: FakeDoc[];
  findRequests: LegacyTodoFindRequest[];
  bulkPayloads: Array<Array<Record<string, unknown>>>;
}

/** In-memory nano-like scope: find filters by selector, bulkDocs stores docs */
function createFakeDb(initialDocs: FakeDoc[]): FakeDb {
  const docs = [...initialDocs];
  const findRequests: LegacyTodoFindRequest[] = [];
  const bulkPayloads: Array<Array<Record<string, unknown>>> = [];
  const db: LegacyTodoDatabase = {
    find: vi.fn(async (request) => {
      findRequests.push(request);
      const matched = docs.filter((doc) => LEGACY_VERSIONS.includes(doc.version));
      const offset = request.bookmark ? Number(request.bookmark) : 0;
      const page = matched.slice(offset, offset + request.limit);
      const next = offset + page.length;
      return {
        docs: [...page],
        ...(next < matched.length ? { bookmark: String(next) } : {}),
      };
    }),
    bulkDocs: vi.fn(async (payload: Array<Record<string, unknown>>) => {
      bulkPayloads.push(payload);
      for (const doc of payload) {
        const index = docs.findIndex((existing) => existing._id === doc._id);
        if (index >= 0) {
          docs[index] = doc as unknown as FakeDoc;
        } else {
          docs.push(doc as unknown as FakeDoc);
        }
      }
      return payload.map((doc) => ({
        id: String(doc._id),
        rev: String(doc._rev),
      })) satisfies BulkDocResult[];
    }),
  };
  return { db, docs, findRequests, bulkPayloads };
}

function legacyAlpha3(id: string, overrides: Partial<FakeDoc> = {}): FakeDoc {
  return {
    _id: id,
    _rev: `2-${id}`,
    version: 'alpha3',
    title: 'write docs',
    due: '2026-01-15T10:00:00.000Z',
    ...overrides,
  };
}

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
});

describe('createMigrateLegacyTodos', () => {
  it('queries legacy versions with bookmark pagination and a 500 limit', async () => {
    const fake = createFakeDb([legacyAlpha3('todo-1')]);
    const migrate = createMigrateLegacyTodos({
      listActiveUsers: async () => [userEntry('alice', 'active')],
      getUserDatabase: async () => fake.db,
    });

    const result = await migrate();

    expect(result.migrated).toBe(1);
    expect(fake.findRequests[0]).toEqual({
      selector: { version: { $in: ['alpha1', 'alpha2', 'alpha3'] } },
      limit: 500,
    });
    expect(fake.docs[0]).toMatchObject({ _id: 'todo-1', version: 'alpha4' });
  });

  it('migrates alpha3 todos through migrateTodo and preserves _id and _rev', async () => {
    const fake = createFakeDb([legacyAlpha3('todo-9', { title: '14:30 write docs' })]);
    const migrate = createMigrateLegacyTodos({
      listActiveUsers: async () => [userEntry('alice', 'active')],
      getUserDatabase: async () => fake.db,
    });

    await migrate();

    const payload = fake.bulkPayloads.flat();
    expect(payload).toHaveLength(1);
    expect(payload[0]).toMatchObject({
      _id: 'todo-9',
      _rev: '2-todo-9',
      version: 'alpha4',
      scheduledTime: '14:30',
      title: 'write docs',
      due: '2026-01-15',
    });
  });

  it('leaves alpha4 documents untouched', async () => {
    const alpha4: FakeDoc = {
      _id: 'todo-new',
      _rev: '1-todo-new',
      version: 'alpha4',
      title: 'modern',
      due: '2026-01-15',
    };
    const fake = createFakeDb([alpha4]);
    const migrate = createMigrateLegacyTodos({
      listActiveUsers: async () => [userEntry('alice', 'active')],
      getUserDatabase: async () => fake.db,
    });

    const result = await migrate();

    expect(result.migrated).toBe(0);
    expect(fake.bulkPayloads).toHaveLength(0);
    expect(fake.docs[0]).toEqual(alpha4);
  });

  it('is idempotent: a second run migrates nothing', async () => {
    const fake = createFakeDb([legacyAlpha3('todo-1'), legacyAlpha3('todo-2')]);
    const getUserDatabase = async () => fake.db;
    const migrate = createMigrateLegacyTodos({
      listActiveUsers: async () => [userEntry('alice', 'active')],
      getUserDatabase,
    });

    const first = await migrate();
    const findCallsAfterFirst = fake.findRequests.length;
    const bulkCallsAfterFirst = fake.bulkPayloads.length;
    const second = await migrate();

    expect(first.migrated).toBe(2);
    expect(second).toMatchObject({ total: 1, succeeded: 1, failed: 0, migrated: 0, skipped: 0 });
    expect(fake.bulkPayloads.length).toBe(bulkCallsAfterFirst);
    expect(fake.docs.every((doc) => doc.version === 'alpha4')).toBe(true);
    expect(fake.findRequests.length).toBeGreaterThan(findCallsAfterFirst);
  });

  it('walks every page when a user has more than one page of todos', async () => {
    const many = Array.from({ length: 600 }, (_, index) => legacyAlpha3(`todo-${index}`));
    const fake = createFakeDb(many);
    const migrate = createMigrateLegacyTodos({
      listActiveUsers: async () => [userEntry('alice', 'active')],
      getUserDatabase: async () => fake.db,
    });

    const result = await migrate();

    expect(result.migrated).toBe(600);
    expect(fake.findRequests.map((request) => request.bookmark ?? undefined)).toEqual([
      undefined,
      '500',
    ]);
  });

  it('skips documents migrateTodo rejects without failing the user', async () => {
    const broken: FakeDoc = { _id: 'todo-bad', _rev: '1-todo-bad', version: 'alpha3' };
    const fake = createFakeDb([broken, legacyAlpha3('todo-ok')]);
    const migrate = createMigrateLegacyTodos({
      listActiveUsers: async () => [userEntry('alice', 'active')],
      getUserDatabase: async () => fake.db,
    });

    const result = await migrate();

    expect(result).toMatchObject({ succeeded: 1, failed: 0, migrated: 1, skipped: 1 });
    expect(fake.bulkPayloads.flat().map((doc) => doc._id)).toEqual(['todo-ok']);
  });

  it('isolates per-user errors and continues with remaining users', async () => {
    const bobDb = createFakeDb([legacyAlpha3('todo-bob')]);
    const migrate = createMigrateLegacyTodos({
      listActiveUsers: async () => [userEntry('alice', 'active'), userEntry('bob', 'active')],
      getUserDatabase: async (username) => {
        if (username === 'alice') throw new Error('registry unavailable');
        return bobDb.db;
      },
    });

    const result = await migrate();

    expect(result).toMatchObject({ total: 2, succeeded: 1, failed: 1, migrated: 1 });
  });

  it('uses the registry and getUserDatabase by default, filtering active users', async () => {
    const aliceDb = createFakeDb([legacyAlpha3('todo-alice')]);
    registryList.mockResolvedValue([userEntry('alice', 'active'), userEntry('bob', 'suspended')]);
    registryGetUserDatabase.mockResolvedValue(aliceDb.db);

    const result = await createMigrateLegacyTodos()();

    expect(result).toMatchObject({ total: 1, succeeded: 1, migrated: 1 });
    expect(registryGetUserDatabase).toHaveBeenCalledWith('alice');
  });
});
