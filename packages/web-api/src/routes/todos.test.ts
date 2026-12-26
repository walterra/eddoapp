/**
 * Unit tests for the todo REST API.
 * Mocks the nano database scope behind userDatabaseMiddleware; no Docker, no network.
 */
import { SchemaValidationError } from '@eddo/core-shared/validation/schema_parser';
import { Hono } from 'hono';
import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TEST_SECRET = 'test-secret-key-at-least-32-characters-long-for-testing';

const { mockDb } = vi.hoisted(() => ({
  mockDb: {
    destroy: vi.fn(),
    fetch: vi.fn(),
    find: vi.fn(),
    get: vi.fn(),
    insert: vi.fn(),
    view: vi.fn(),
  },
}));

vi.mock('nano', () => ({
  default: () => ({ db: { use: () => mockDb } }),
}));

vi.mock('../config', () => ({
  config: {
    couchdb: { url: 'http://admin:password@localhost:5984' },
    getCouchDbAuthHeader: () => undefined,
    getCouchDbBaseUrl: () => 'http://localhost:5984/',
    jwtSecret: 'test-secret-key-at-least-32-characters-long-for-testing',
  },
}));

vi.mock('@eddo/core-server', () => ({
  createEnv: () => ({ COUCHDB_URL: 'http://admin:password@localhost:5984' }),
  createUserRegistry: () => ({
    findByUsername: async () => ({ status: 'active', username: 'alice' }),
  }),
  getUserDatabaseName: (_env: unknown, username: string) => `eddo_user_${username}`,
}));

import { createTodosRoutes } from './todos';
import type { TodoDb } from './todos_handlers';

interface TodoFixture {
  readonly _id: string;
  readonly _rev: string;
  readonly active: Record<string, string | null>;
  readonly completed: string | null;
  readonly context: string;
  readonly description: string;
  readonly due: string;
  readonly link: string | null;
  readonly repeat: number | null;
  readonly tags: string[];
  readonly title: string;
  readonly version: 'alpha4';
}

function todoFixture(id: string, overrides: Partial<TodoFixture> = {}): TodoFixture {
  return {
    _id: id,
    _rev: '1-alpha',
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: '2026-01-05',
    link: null,
    repeat: null,
    tags: [],
    title: `Todo ${id}`,
    version: 'alpha4',
    ...overrides,
  };
}

function newTodoBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: '2026-01-05',
    link: null,
    repeat: null,
    tags: ['gtd:next'],
    title: 'New todo',
    version: 'alpha4',
    ...overrides,
  };
}

/** Builds a 404 error mimicking a missing CouchDB view */
const viewMissingError = (): Error => {
  const error = new Error('missing') as Error & { statusCode: number; error: string };
  error.statusCode = 404;
  error.error = 'not_found';
  return error;
};

const notFoundError = (): Error => {
  const error = new Error('not_found') as Error & { statusCode: number };
  error.statusCode = 404;
  return error;
};

function authHeaders(): Record<string, string> {
  const token = jwt.sign({ userId: 'user-1', username: 'alice' }, TEST_SECRET, { expiresIn: '1h' });
  return { Authorization: `Bearer ${token}` };
}

describe('todo REST routes', () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    const todos = createTodosRoutes(() => mockDb as unknown as TodoDb);
    app = new Hono();
    app.route('/api/todos', todos);
  });

  describe('authentication', () => {
    it('rejects requests without a bearer token', async () => {
      const response = await app.request('/api/todos/active');
      expect(response.status).toBe(401);
      expect(mockDb.find).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/todos (date range)', () => {
    it('queries mango with the alpha4 due range selector', async () => {
      mockDb.find.mockResolvedValue({ docs: [] });
      const response = await app.request('/api/todos?start=2026-01-01&end=2026-01-07', {
        headers: authHeaders(),
      });

      expect(response.status).toBe(200);
      expect(mockDb.find).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 10000,
          selector: { due: { $gte: '2026-01-01', $lte: '2026-01-07' }, version: 'alpha4' },
          sort: [{ due: 'asc' }],
          use_index: 'version-due-index',
        }),
      );
    });

    it('returns todos sorted by due then _id', async () => {
      mockDb.find.mockResolvedValue({
        docs: [
          todoFixture('2026-01-02T00:00:00.000Z'),
          todoFixture('2026-01-01T00:00:00.000Z'),
          todoFixture('2026-01-09T00:00:00.000Z', { due: '2026-01-03' }),
        ],
      });

      const response = await app.request('/api/todos?start=2026-01-01&end=2026-01-07', {
        headers: authHeaders(),
      });
      const body = (await response.json()) as { todos: TodoFixture[] };

      expect(body.todos.map((todo) => todo._id)).toEqual([
        '2026-01-09T00:00:00.000Z',
        '2026-01-01T00:00:00.000Z',
        '2026-01-02T00:00:00.000Z',
      ]);
    });

    it('rejects missing or malformed range parameters with 400', async () => {
      const missing = await app.request('/api/todos', { headers: authHeaders() });
      expect(missing.status).toBe(400);

      const malformed = await app.request('/api/todos?start=01-01&end=2026-01-02', {
        headers: authHeaders(),
      });
      expect(malformed.status).toBe(400);
      expect(mockDb.find).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/todos/children', () => {
    it('queries mango with the parent id $in selector', async () => {
      mockDb.find.mockResolvedValue({ docs: [todoFixture('2026-01-02T00:00:00.000Z')] });
      const response = await app.request('/api/todos/children?parents=parent-a,parent-b', {
        headers: authHeaders(),
      });
      const body = (await response.json()) as { todos: TodoFixture[] };

      expect(response.status).toBe(200);
      expect(mockDb.find).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 10000,
          selector: { parentId: { $in: ['parent-a', 'parent-b'] }, version: 'alpha4' },
        }),
      );
      expect(body.todos).toHaveLength(1);
    });

    it('returns no todos and skips the query for empty parent lists', async () => {
      const response = await app.request('/api/todos/children?parents=%20', {
        headers: authHeaders(),
      });
      const body = (await response.json()) as { todos: TodoFixture[] };

      expect(response.status).toBe(200);
      expect(body.todos).toEqual([]);
      expect(mockDb.find).not.toHaveBeenCalled();
    });

    it('rejects missing parents parameter with 400', async () => {
      const response = await app.request('/api/todos/children', { headers: authHeaders() });
      expect(response.status).toBe(400);
      expect(mockDb.find).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/todos/contexts', () => {
    it('returns grouped context keys from the reduce view', async () => {
      mockDb.view.mockResolvedValue({
        rows: [
          { id: null, key: 'work', value: 3 },
          { id: null, key: 'alpha', value: 1 },
        ],
      });

      const response = await app.request('/api/todos/contexts', { headers: authHeaders() });
      const body = (await response.json()) as { contexts: string[] };

      expect(body.contexts).toEqual(['alpha', 'work']);
      expect(mockDb.view).toHaveBeenCalledWith('contexts', 'by_context', { group_level: 1 });
    });

    it('falls back to Mango when the contexts view is missing', async () => {
      mockDb.view.mockRejectedValue(viewMissingError());
      mockDb.find.mockResolvedValue({
        docs: [
          { _id: '1', _rev: '1-a', context: 'work' },
          { _id: '2', _rev: '1-b', context: ' work ' },
          { _id: '3', _rev: '1-c' },
        ],
      });

      const response = await app.request('/api/todos/contexts', { headers: authHeaders() });
      const body = (await response.json()) as { contexts: string[] };

      expect(body.contexts).toEqual(['work']);
      expect(mockDb.find).toHaveBeenCalledWith(
        expect.objectContaining({ fields: ['context'], selector: { version: 'alpha4' } }),
      );
    });
  });

  describe('GET /api/todos/tags', () => {
    it('returns grouped tag keys from the reduce view', async () => {
      mockDb.view.mockResolvedValue({
        rows: [
          { id: null, key: 'gtd:next', value: 5 },
          { id: null, key: 'urgent', value: 2 },
        ],
      });

      const response = await app.request('/api/todos/tags', { headers: authHeaders() });
      const body = (await response.json()) as { tags: string[] };

      expect(body.tags).toEqual(['gtd:next', 'urgent']);
      expect(mockDb.view).toHaveBeenCalledWith('tags', 'by_tag', { group_level: 1 });
    });

    it('falls back to Mango when the tags view is missing', async () => {
      mockDb.view.mockRejectedValue(viewMissingError());
      mockDb.find.mockResolvedValue({
        docs: [
          { _id: '1', _rev: '1-a', tags: ['gtd:next', 'urgent'] },
          { _id: '2', _rev: '1-b', tags: ['gtd:next', ''] },
        ],
      });

      const response = await app.request('/api/todos/tags', { headers: authHeaders() });
      const body = (await response.json()) as { tags: string[] };

      expect(body.tags).toEqual(['gtd:next', 'urgent']);
      expect(mockDb.find).toHaveBeenCalledWith(
        expect.objectContaining({ fields: ['tags'], selector: { version: 'alpha4' } }),
      );
    });
  });

  describe('GET /api/todos/active', () => {
    it('returns ids of todos with a running activity from the tracking view', async () => {
      mockDb.view.mockResolvedValue({
        rows: [
          { id: 'running', key: null, value: null },
          { id: 'running', key: null, value: null },
        ],
      });
      mockDb.fetch.mockResolvedValue({
        rows: [
          {
            id: 'running',
            doc: todoFixture('running', { active: { '2026-01-05T09:00:00.000Z': null } }),
          },
        ],
      });

      const response = await app.request('/api/todos/active', { headers: authHeaders() });
      const body = (await response.json()) as { ids: string[] };

      expect(body.ids).toEqual(['running']);
      expect(mockDb.view).toHaveBeenCalledWith(
        'todos_by_time_tracking_active',
        'byTimeTrackingActive',
        {
          limit: 100000,
        },
      );
      expect(mockDb.fetch).toHaveBeenCalledWith({ keys: ['running'] });
    });

    it('falls back to Mango when the tracking view is missing', async () => {
      mockDb.view.mockRejectedValue(viewMissingError());
      mockDb.find.mockResolvedValue({
        docs: [
          todoFixture('idle', { active: {} }),
          todoFixture('running', { active: { '2026-01-05T09:00:00.000Z': null } }),
        ],
      });

      const response = await app.request('/api/todos/active', { headers: authHeaders() });
      const body = (await response.json()) as { ids: string[] };

      expect(body.ids).toEqual(['running']);
      expect(mockDb.find).toHaveBeenCalledWith(
        expect.objectContaining({ fields: ['active'], selector: { version: 'alpha4' } }),
      );
    });

    it('skips stale view rows without a running entry', async () => {
      mockDb.view.mockResolvedValue({ rows: [{ id: 'stopped', key: null, value: null }] });
      mockDb.fetch.mockResolvedValue({
        rows: [
          {
            id: 'stopped',
            doc: todoFixture('stopped', {
              active: { '2026-01-05T09:00:00.000Z': '2026-01-05T10:00:00.000Z' },
            }),
          },
        ],
      });

      const response = await app.request('/api/todos/active', { headers: authHeaders() });
      const body = (await response.json()) as { ids: string[] };

      expect(body.ids).toEqual([]);
    });
  });

  describe('GET /api/todos/activities', () => {
    it('requires ISO window parameters', async () => {
      const missing = await app.request('/api/todos/activities', { headers: authHeaders() });
      expect(missing.status).toBe(400);

      const malformed = await app.request(
        '/api/todos/activities?start=not-a-date&end=2026-01-07T00:00:00.000Z',
        { headers: authHeaders() },
      );
      expect(malformed.status).toBe(400);
      expect(mockDb.view).not.toHaveBeenCalled();
    });

    it('queries the active view and returns only overlapping entries', async () => {
      mockDb.view.mockResolvedValue({
        rows: [
          {
            id: 'before',
            key: '2026-01-01T08:00:00.000Z',
            value: { from: '2026-01-01T08:00:00.000Z', to: '2026-01-01T09:00:00.000Z' },
          },
          {
            id: 'tracked',
            key: '2026-01-05T09:00:00.000Z',
            value: { from: '2026-01-05T09:00:00.000Z', to: '2026-01-05T10:00:00.000Z' },
          },
          {
            id: 'running',
            key: '2026-01-06T09:00:00.000Z',
            value: { from: '2026-01-06T09:00:00.000Z', to: null },
          },
        ],
      });
      mockDb.fetch.mockResolvedValue({
        rows: [
          {
            id: 'tracked',
            doc: todoFixture('tracked', {
              active: { '2026-01-05T09:00:00.000Z': '2026-01-05T10:00:00.000Z' },
            }),
          },
          {
            id: 'running',
            doc: todoFixture('running', { active: { '2026-01-06T09:00:00.000Z': null } }),
          },
        ],
      });

      const response = await app.request(
        '/api/todos/activities?start=2026-01-05T00:00:00.000Z&end=2026-01-07T00:00:00.000Z',
        { headers: authHeaders() },
      );
      const body = (await response.json()) as { todos: TodoFixture[] };

      expect(body.todos.map((todo) => todo._id)).toEqual(['tracked', 'running']);
      expect(mockDb.view).toHaveBeenCalledWith('todos_by_active', 'byActive', {
        endkey: '2026-01-07T00:00:00.000Z',
        limit: 100000,
      });
      expect(mockDb.fetch).toHaveBeenCalledWith({ keys: ['tracked', 'running'] });
    });

    it('falls back to Mango when the active view is missing', async () => {
      mockDb.view.mockRejectedValue(viewMissingError());
      const withActivity = todoFixture('tracked', {
        active: { '2026-01-05T09:00:00.000Z': null },
      });
      mockDb.find.mockResolvedValue({ docs: [withActivity] });

      const response = await app.request(
        '/api/todos/activities?start=2026-01-05T00:00:00.000Z&end=2026-01-07T00:00:00.000Z',
        { headers: authHeaders() },
      );
      const body = (await response.json()) as { todos: TodoFixture[] };

      expect(body.todos.map((todo) => todo._id)).toEqual(['tracked']);
      expect(mockDb.find).toHaveBeenCalledWith(
        expect.objectContaining({
          fields: ['active'],
          selector: { version: 'alpha4', active: { $exists: true, $ne: {} } },
        }),
      );
    });
  });

  describe('GET /api/todos/:id', () => {
    it('returns the todo document', async () => {
      const todo = todoFixture('todo-1');
      mockDb.get.mockResolvedValue(todo);

      const response = await app.request('/api/todos/todo-1', { headers: authHeaders() });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(todo);
      expect(mockDb.get).toHaveBeenCalledWith('todo-1');
    });

    it('returns 404 for a missing todo', async () => {
      mockDb.get.mockRejectedValue(notFoundError());

      const response = await app.request('/api/todos/missing', { headers: authHeaders() });

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'Todo not found' });
    });

    it('returns 500 for unexpected database errors', async () => {
      mockDb.get.mockRejectedValue(new Error('boom'));

      const response = await app.request('/api/todos/todo-1', { headers: authHeaders() });

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'Internal server error' });
    });
  });

  describe('POST /api/todos', () => {
    it('creates the todo with a server-generated _id and _rev', async () => {
      mockDb.insert.mockResolvedValue({ id: 'generated-1', ok: true, rev: '1-new' });

      const response = await app.request('/api/todos', {
        body: JSON.stringify(newTodoBody()),
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'POST',
      });
      const body = (await response.json()) as Record<string, unknown>;

      expect(response.status).toBe(201);
      expect(body).toMatchObject({ _id: 'generated-1', _rev: '1-new', title: 'New todo' });
      const inserted = mockDb.insert.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(inserted).not.toHaveProperty('_id');
    });

    it('rejects unknown fields and _id with 400 without writing', async () => {
      const unknownField = await app.request('/api/todos', {
        body: JSON.stringify(newTodoBody({ bogus: true })),
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'POST',
      });
      expect(unknownField.status).toBe(400);

      const withId = await app.request('/api/todos', {
        body: JSON.stringify(newTodoBody({ _id: 'client-id' })),
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'POST',
      });
      expect(withId.status).toBe(400);
      expect(mockDb.insert).not.toHaveBeenCalled();
    });

    it('rejects a malformed alpha4 body with 400', async () => {
      const response = await app.request('/api/todos', {
        body: JSON.stringify({ ...newTodoBody(), title: 42 }),
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'POST',
      });

      expect(response.status).toBe(400);
      expect(mockDb.insert).not.toHaveBeenCalled();
    });

    it('rejects invalid JSON with 400', async () => {
      const response = await app.request('/api/todos', {
        body: '{not json',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'POST',
      });

      expect(response.status).toBe(400);
    });
  });

  describe('PUT /api/todos/:id', () => {
    it('merges update fields onto the current revision, ignoring client _rev', async () => {
      const current = todoFixture('todo-1', { title: 'Old title' });
      mockDb.get.mockResolvedValue(current);
      mockDb.insert.mockResolvedValue({ id: 'todo-1', ok: true, rev: '2-beta' });

      const response = await app.request('/api/todos/todo-1', {
        body: JSON.stringify({ ...newTodoBody({ title: 'New title' }), _rev: 'client-rev' }),
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'PUT',
      });
      const body = (await response.json()) as Record<string, unknown>;

      expect(response.status).toBe(200);
      expect(body).toMatchObject({ _id: 'todo-1', _rev: '2-beta', title: 'New title' });
      const inserted = mockDb.insert.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(inserted).toMatchObject({ _id: 'todo-1', _rev: '1-alpha', title: 'New title' });
      expect(inserted).not.toHaveProperty('_rev', 'client-rev');
    });

    it('returns 404 for a missing todo', async () => {
      mockDb.get.mockRejectedValue(notFoundError());

      const response = await app.request('/api/todos/missing', {
        body: JSON.stringify(newTodoBody()),
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'PUT',
      });

      expect(response.status).toBe(404);
      expect(mockDb.insert).not.toHaveBeenCalled();
    });

    it('rejects bodies with unknown fields with 400', async () => {
      const response = await app.request('/api/todos/todo-1', {
        body: JSON.stringify(newTodoBody({ bogus: true })),
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'PUT',
      });

      expect(response.status).toBe(400);
      expect(mockDb.insert).not.toHaveBeenCalled();
    });
  });

  describe('DELETE /api/todos/:id', () => {
    it('deletes with the current revision and returns 204', async () => {
      mockDb.get.mockResolvedValue(todoFixture('todo-1', { _rev: '3-gamma' }));
      mockDb.destroy.mockResolvedValue({ ok: true });

      const response = await app.request('/api/todos/todo-1', {
        headers: authHeaders(),
        method: 'DELETE',
      });

      expect(response.status).toBe(204);
      expect(mockDb.destroy).toHaveBeenCalledWith('todo-1', '3-gamma');
    });

    it('returns 404 for a missing todo', async () => {
      mockDb.get.mockRejectedValue(notFoundError());

      const response = await app.request('/api/todos/missing', {
        headers: authHeaders(),
        method: 'DELETE',
      });

      expect(response.status).toBe(404);
      expect(mockDb.destroy).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/todos/bulk', () => {
    it('updates valid todos and reports partial failures', async () => {
      mockDb.get.mockImplementation(async (id: string) => {
        if (id === 'missing') throw notFoundError();
        return todoFixture(id, { _rev: '1-alpha' });
      });
      mockDb.insert.mockResolvedValue({ id: 'todo-1', ok: true, rev: '2-beta' });

      const response = await app.request('/api/todos/bulk', {
        body: JSON.stringify({
          todos: [
            { ...newTodoBody({ title: 'Updated' }), _id: 'todo-1', _rev: 'client-rev' },
            { _id: 'invalid', title: 'no alpha4 fields' },
            { ...newTodoBody(), _id: 'missing' },
          ],
        }),
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'POST',
      });
      const body = (await response.json()) as {
        failed: { error: string; id: string }[];
        updated: Record<string, unknown>[];
      };

      expect(response.status).toBe(200);
      expect(body.updated).toHaveLength(1);
      expect(body.updated[0]).toMatchObject({ _id: 'todo-1', _rev: '2-beta', title: 'Updated' });
      expect(body.failed).toHaveLength(2);
      expect(body.failed[0]?.id).toBe('invalid');
      expect(body.failed[1]).toEqual({ error: 'Todo not found', id: 'missing' });
      const inserted = mockDb.insert.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(inserted).toMatchObject({ _rev: '1-alpha' });
    });

    it('rejects payloads without a todos array with 400', async () => {
      const response = await app.request('/api/todos/bulk', {
        body: JSON.stringify({ todo: [] }),
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        method: 'POST',
      });

      expect(response.status).toBe(400);
      expect(mockDb.insert).not.toHaveBeenCalled();
    });
  });

  describe('schema helpers', () => {
    it('removeClientRevision strips only _rev from objects', async () => {
      const { removeClientRevision } = await import('./todos_schemas');
      expect(removeClientRevision({ _id: 'a', _rev: 'x', title: 't' })).toEqual({
        _id: 'a',
        title: 't',
      });
      expect(removeClientRevision('string')).toBe('string');
      expect(removeClientRevision(null)).toBeNull();
    });

    it('exports SchemaValidationError for boundary handling', () => {
      expect(new SchemaValidationError([]).name).toBe('SchemaValidationError');
    });
  });
});
