/**
 * REST routes for todo attachments.
 *
 * Attachment metadata documents and blobs live in the per-user attachments
 * database (eddo_attachments_{username}) provided by userDatabaseMiddleware.
 * Document IDs contain slashes ({todoId}/desc/{filename} or
 * {todoId}/note/{noteId}/{filename}) and are captured with a wildcard route
 * param. Data-layer helpers live in attachment-helpers.ts.
 */
import { Hono, type Context } from 'hono';

import { getUserDatabaseContext, userDatabaseMiddleware } from '../middleware/user-db';
import { logger, withSpan } from '../utils/logger';
import {
  checkAttachmentLimits,
  createAttachmentsScope,
  fetchAttachmentBlob,
  fetchAttachmentRecord,
  parseUploadRequest,
  storeUpload,
  type AttachmentUploadResult,
} from './attachment-helpers';

/** Lists attachment metadata documents for a todo */
async function handleListAttachments(c: Context): Promise<Response> {
  const todoId = c.req.query('todoId');
  if (!todoId) return c.json({ error: 'todoId query parameter is required' }, 400);
  return withSpan('attachment_rest_list', { 'db.operation': 'list_attachments' }, async (span) => {
    try {
      const context = getUserDatabaseContext(c);
      span.setAttribute('user.name', context.username);
      span.setAttribute('db.name', context.attachmentsDatabaseName);
      const scope = createAttachmentsScope(context);
      const result = await scope.list({
        startkey: `${todoId}/`,
        endkey: `${todoId}/\ufff0`,
        include_docs: true,
      });
      const attachments = result.rows.map((row) => row.doc).filter((doc) => doc !== undefined);
      return c.json({ attachments });
    } catch (error) {
      logger.error({ error }, 'Attachment list failed');
      return c.json({ error: 'Failed to list attachments' }, 500);
    }
  });
}

/** Fetches a single attachment metadata document */
async function handleGetAttachment(c: Context): Promise<Response> {
  const docId = c.req.param('docId');
  if (!docId) return c.json({ error: 'Attachment not found' }, 404);
  return withSpan('attachment_rest_get', { 'db.operation': 'get_attachment' }, async (span) => {
    try {
      const context = getUserDatabaseContext(c);
      span.setAttribute('user.name', context.username);
      const scope = createAttachmentsScope(context);
      const doc = await fetchAttachmentRecord(scope, docId);
      if (!doc) return c.json({ error: 'Attachment not found' }, 404);
      return c.json(doc);
    } catch (error) {
      logger.error({ error }, 'Attachment fetch failed');
      return c.json({ error: 'Failed to fetch attachment' }, 500);
    }
  });
}

/** Streams the raw attachment blob with its stored content type */
async function handleGetAttachmentFile(c: Context): Promise<Response> {
  const docId = c.req.param('docId');
  if (!docId) return c.json({ error: 'Attachment not found' }, 404);
  return withSpan(
    'attachment_rest_get_file',
    { 'db.operation': 'get_attachment_file' },
    async (span) => {
      try {
        const context = getUserDatabaseContext(c);
        span.setAttribute('user.name', context.username);
        const result = await fetchAttachmentBlob(context, docId);
        if (result.notFound) return c.json({ error: 'Attachment not found' }, 404);
        if (!result.file) return c.json({ error: result.error ?? 'Attachment fetch failed' }, 502);
        return new Response(result.file.bytes, {
          status: 200,
          headers: { 'Content-Type': result.file.contentType },
        });
      } catch (error) {
        logger.error({ error }, 'Attachment file fetch failed');
        return c.json({ error: 'Failed to fetch attachment file' }, 500);
      }
    },
  );
}

/** Stores an attachment upload from a multipart/form-data request */
async function handlePutAttachment(c: Context): Promise<Response> {
  return withSpan('attachment_rest_put', { 'db.operation': 'put_attachment' }, async (span) => {
    try {
      const formData = await c.req.formData().catch(() => null);
      if (!formData) return c.json({ error: 'Expected multipart/form-data body' }, 400);
      const parsed = await parseUploadRequest(formData);
      if (!parsed.meta || !parsed.file)
        return c.json({ error: parsed.error ?? 'Invalid upload' }, 400);
      const limitCheck = checkAttachmentLimits(parsed.meta, parsed.file);
      if (!limitCheck.valid)
        return c.json({ error: limitCheck.error ?? 'Invalid attachment' }, 400);
      const context = getUserDatabaseContext(c);
      span.setAttribute('user.name', context.username);
      const scope = createAttachmentsScope(context);
      const uploaded: AttachmentUploadResult = await storeUpload(scope, parsed.meta, parsed.file);
      return c.json(uploaded, 201);
    } catch (error) {
      logger.error({ error }, 'Attachment upload failed');
      return c.json({ error: 'Failed to store attachment' }, 500);
    }
  });
}

/** Deletes an attachment document with its blob */
async function handleDeleteAttachment(c: Context): Promise<Response> {
  const docId = c.req.param('docId');
  if (!docId) return c.json({ error: 'Attachment not found' }, 404);
  return withSpan(
    'attachment_rest_delete',
    { 'db.operation': 'delete_attachment' },
    async (span) => {
      try {
        const context = getUserDatabaseContext(c);
        span.setAttribute('user.name', context.username);
        const scope = createAttachmentsScope(context);
        const existing = await fetchAttachmentRecord(scope, docId);
        if (!existing) return c.json({ error: 'Attachment not found' }, 404);
        await scope.destroy(docId, existing._rev!);
        return c.body(null, 204);
      } catch (error) {
        logger.error({ error }, 'Attachment delete failed');
        return c.json({ error: 'Failed to delete attachment' }, 500);
      }
    },
  );
}

const attachmentsApp = new Hono();
attachmentsApp.use('/*', userDatabaseMiddleware);
attachmentsApp.get('/', handleListAttachments);
attachmentsApp.get('/:docId{.*}/file', handleGetAttachmentFile);
attachmentsApp.get('/:docId{.*}', handleGetAttachment);
attachmentsApp.put('/:docId{.*}', handlePutAttachment);
attachmentsApp.delete('/:docId{.*}', handleDeleteAttachment);

export { attachmentsApp as attachmentsRoutes };
