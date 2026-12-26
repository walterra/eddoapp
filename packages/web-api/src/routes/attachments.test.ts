// @vitest-environment node
/**
 * Unit tests for the attachments REST routes with a mocked nano scope.
 * No CouchDB, no network: nano and global fetch are mocked.
 */
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  scope: {
    list: vi.fn(),
    get: vi.fn(),
    insert: vi.fn(),
    destroy: vi.fn(),
  },
  fetch: vi.fn(),
}));

vi.mock('nano', () => ({
  default: () => ({ db: { use: () => mocks.scope } }),
}));

vi.mock('../config', () => ({
  config: {
    couchdb: { url: 'http://couch.test:5984' },
    getCouchDbAuthHeader: () => undefined,
  },
}));

vi.mock('../utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  withSpan: (
    _name: string,
    _attributes: unknown,
    fn: (span: { setAttribute: (k: string, v: string) => void }) => unknown,
  ) => fn({ setAttribute: () => undefined }),
}));

vi.mock('../middleware/user-db', () => {
  const context = {
    userId: 'user-1',
    username: 'alice',
    userDatabaseName: 'eddo_alice',
    userDatabaseUrl: 'http://couch.test:5984/eddo_alice',
    attachmentsDatabaseName: 'eddo_attachments_alice',
    attachmentsDatabaseUrl: 'http://couch.test:5984/eddo_attachments_alice',
  };
  return {
    userDatabaseMiddleware: async (_c: unknown, next: () => Promise<void>) => {
      await next();
    },
    getUserDatabaseContext: () => context,
  };
});

import { attachmentsRoutes } from './attachments';

const DOC_ID = '2026-01-01T00:00:00.000Z/desc/photo.png';

function metaJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    todoId: '2026-01-01T00:00:00.000Z',
    type: 'desc',
    filename: 'photo.png',
    contentType: 'image/png',
    size: 4,
    ...overrides,
  });
}

/** Builds a multipart body without depending on realm-specific FormData */
function buildMultipart(fields: Array<{ name: string; value: string | Uint8Array }>): {
  body: string;
  headers: Record<string, string>;
} {
  const boundary = '----eddtestboundary';
  let body = '';
  for (const field of fields) {
    const isBinary = typeof field.value !== 'string';
    const content = isBinary
      ? Buffer.from(field.value as Uint8Array).toString('latin1')
      : (field.value as string);
    const disposition = isBinary
      ? `form-data; name="${field.name}"; filename="${field.name}"`
      : `form-data; name="${field.name}"`;
    body += `--${boundary}\r\nContent-Disposition: ${disposition}\r\n\r\n${content}\r\n`;
  }
  body += `--${boundary}--\r\n`;
  return { body, headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` } };
}

function putRequest(meta: string, bytes: Uint8Array): Request {
  const multipart = buildMultipart([
    { name: 'meta', value: meta },
    { name: 'file', value: bytes },
  ]);
  return new Request(`http://localhost/api/attachments/${DOC_ID}`, {
    method: 'PUT',
    body: multipart.body,
    headers: multipart.headers,
  });
}

const app: Hono = new Hono().route('/api/attachments', attachmentsRoutes);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', mocks.fetch);
  mocks.scope.insert.mockResolvedValue({ ok: true, id: DOC_ID, rev: '2-abc' });
  mocks.scope.destroy.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GET /api/attachments', () => {
  it('requires the todoId query parameter', async () => {
    const response = await app.request('/api/attachments');
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'todoId query parameter is required' });
  });

  it('lists attachment docs in the todoId range', async () => {
    mocks.scope.list.mockResolvedValue({
      rows: [{ doc: { _id: DOC_ID, todoId: '2026-01-01T00:00:00.000Z', _rev: '1-a' } }],
    });
    const response = await app.request(`/api/attachments?todoId=2026-01-01T00:00:00.000Z`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { attachments: unknown[] };
    expect(body.attachments).toHaveLength(1);
    expect(mocks.scope.list).toHaveBeenCalledWith({
      startkey: '2026-01-01T00:00:00.000Z/',
      endkey: '2026-01-01T00:00:00.000Z/\ufff0',
      include_docs: true,
    });
  });
});

describe('GET /api/attachments/:docId', () => {
  it('returns the metadata doc', async () => {
    mocks.scope.get.mockResolvedValue({ _id: DOC_ID, _rev: '1-a', contentType: 'image/png' });
    const response = await app.request(`/api/attachments/${encodeURIComponent(DOC_ID)}`);
    expect(response.status).toBe(200);
    expect(mocks.scope.get).toHaveBeenCalledWith(DOC_ID);
  });

  it('returns 404 when the doc is missing', async () => {
    mocks.scope.get.mockRejectedValue({ statusCode: 404, reason: 'not_found' });
    const response = await app.request(`/api/attachments/${encodeURIComponent(DOC_ID)}`);
    expect(response.status).toBe(404);
  });
});

describe('GET /api/attachments/:docId/file', () => {
  it('streams raw bytes with the stored content type', async () => {
    mocks.fetch.mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
    );
    const response = await app.request(`/api/attachments/${encodeURIComponent(DOC_ID)}/file`);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(mocks.fetch).toHaveBeenCalledWith(
      `http://couch.test:5984/eddo_attachments_alice/${encodeURIComponent(DOC_ID)}/file`,
      { headers: {} },
    );
  });

  it('returns 404 when the attachment is missing', async () => {
    mocks.fetch.mockResolvedValue(new Response(null, { status: 404 }));
    const response = await app.request(`/api/attachments/${encodeURIComponent(DOC_ID)}/file`);
    expect(response.status).toBe(404);
  });
});

describe('PUT /api/attachments/:docId', () => {
  it('rejects a non-multipart body', async () => {
    const response = await app.request(`/api/attachments/${encodeURIComponent(DOC_ID)}`, {
      method: 'PUT',
      body: 'not-multipart',
      headers: { 'Content-Type': 'text/plain' },
    });
    expect(response.status).toBe(400);
  });

  it('rejects invalid meta JSON', async () => {
    const response = await app.request(putRequest('{not-json', new Uint8Array([1])));
    expect(response.status).toBe(400);
  });

  it('rejects meta missing required fields', async () => {
    const response = await app.request(
      putRequest(JSON.stringify({ todoId: 'x' }), new Uint8Array([1])),
    );
    expect(response.status).toBe(400);
    expect((await response.json()) as { error: string }).toEqual({
      error: "type must be 'desc' or 'note'",
    });
  });

  it('rejects note attachments without noteId', async () => {
    const response = await app.request(putRequest(metaJson({ type: 'note' }), new Uint8Array([1])));
    expect(response.status).toBe(400);
  });

  it('rejects disallowed content types', async () => {
    const response = await app.request(
      putRequest(metaJson({ contentType: 'image/svg+xml' }), new Uint8Array([1])),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error:
        'Content type not allowed. Allowed: image/jpeg, image/png, image/gif, image/webp, application/pdf',
    });
  });

  it('rejects files exceeding the 5MB limit', async () => {
    const huge = new Uint8Array(5 * 1024 * 1024 + 1);
    const response = await app.request(putRequest(metaJson(), huge));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'File size exceeds 5MB limit' });
  });

  it('stores the upload with a native file attachment and server-side createdAt', async () => {
    mocks.scope.get.mockRejectedValue({ statusCode: 404, reason: 'not_found' });
    const bytes = new Uint8Array([0x31, 0x32, 0x33, 0x34]);
    const response = await app.request(putRequest(metaJson(), bytes));
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ docId: DOC_ID, rev: '2-abc' });
    expect(mocks.scope.insert).toHaveBeenCalledTimes(1);
    const inserted = mocks.scope.insert.mock.calls[0][0] as Record<string, unknown>;
    expect(inserted._id).toBe(DOC_ID);
    expect(inserted._rev).toBeUndefined();
    expect(inserted.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(inserted.size).toBe(4);
    const attachments = inserted._attachments as Record<
      string,
      { content_type: string; data: string }
    >;
    expect(attachments.file.content_type).toBe('image/png');
    expect(attachments.file.data).toBe(Buffer.from(bytes).toString('base64'));
  });

  it('preserves the existing _rev when overwriting', async () => {
    mocks.scope.get.mockResolvedValue({ _id: DOC_ID, _rev: '7-old' });
    const response = await app.request(putRequest(metaJson(), new Uint8Array([1, 2])));
    expect(response.status).toBe(201);
    const inserted = mocks.scope.insert.mock.calls[0][0] as Record<string, unknown>;
    expect(inserted._rev).toBe('7-old');
    expect(inserted.size).toBe(2);
  });

  it('rejects filenames containing path separators', async () => {
    const response = await app.request(
      putRequest(metaJson({ filename: 'a/b.png' }), new Uint8Array([1])),
    );
    expect(response.status).toBe(400);
  });
});

describe('DELETE /api/attachments/:docId', () => {
  it('deletes with the current revision and returns 204', async () => {
    mocks.scope.get.mockResolvedValue({ _id: DOC_ID, _rev: '3-cur' });
    const response = await app.request(
      `http://localhost/api/attachments/${encodeURIComponent(DOC_ID)}`,
      { method: 'DELETE' },
    );
    expect(response.status).toBe(204);
    expect(mocks.scope.destroy).toHaveBeenCalledWith(DOC_ID, '3-cur');
  });

  it('returns 404 when the doc is missing', async () => {
    mocks.scope.get.mockRejectedValue({ statusCode: 404, reason: 'not_found' });
    const response = await app.request(
      `http://localhost/api/attachments/${encodeURIComponent(DOC_ID)}`,
      { method: 'DELETE' },
    );
    expect(response.status).toBe(404);
  });
});
