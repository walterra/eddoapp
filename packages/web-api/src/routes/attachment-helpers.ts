/**
 * Data-layer helpers for the attachments REST routes.
 *
 * Encapsulates nano access to the per-user attachments database, multipart
 * upload parsing, AttachmentDoc metadata validation, and native CouchDB
 * attachment storage (blob named 'file', base64-encoded).
 */
import {
  type AttachmentDoc,
  type AttachmentValidationResult,
  buildAttachmentDocId,
  validateAttachment,
} from '@eddo/core-shared';
import type { DocumentScope } from 'nano';
import nano from 'nano';

import { config } from '../config';
import { getUserDatabaseContext } from '../middleware/user-db';

/** User database context provided by userDatabaseMiddleware */
export type UserDatabaseContext = ReturnType<typeof getUserDatabaseContext>;

/** Attachment document stored in the attachments database, including the blob stub */
export interface AttachmentRecord extends AttachmentDoc {
  _rev?: string;
  _attachments?: Record<string, { content_type: string; data: string }>;
}

/** Raw attachment blob fetched from the attachments database */
export interface AttachmentFile {
  bytes: ArrayBuffer;
  contentType: string;
}

/** Validated attachment metadata from the multipart 'meta' field */
export interface AttachmentMeta {
  todoId: string;
  type: 'desc' | 'note';
  noteId?: string;
  filename: string;
  contentType: string;
  size: number;
}

/** Result of parsing the multipart 'meta' JSON field */
export interface MetaParseResult {
  meta?: AttachmentMeta;
  error?: string;
}

/** Result of parsing a multipart upload request */
export interface UploadParseResult extends MetaParseResult {
  file?: Uint8Array;
}

/** Result of downloading the raw attachment blob */
export interface BlobFetchResult {
  file?: AttachmentFile;
  notFound?: boolean;
  error?: string;
}

/** Upload result returned by the PUT endpoint */
export interface AttachmentUploadResult {
  docId: string;
  rev: string;
}

/** Checks if a nano error is a CouchDB 404 */
export function isNotFoundError(error: unknown): boolean {
  return Boolean(
    error && typeof error === 'object' && 'statusCode' in error && error.statusCode === 404,
  );
}

/** Duck-typed check for multipart file fields (Blob or File) */
function isFileLike(value: unknown): value is Blob {
  return (
    value instanceof Blob ||
    (typeof value === 'object' &&
      value !== null &&
      typeof (value as Blob).arrayBuffer === 'function')
  );
}

/** Validates a parsed meta object against the AttachmentDoc shape */
function firstMetaValidationError(record: Record<string, unknown>): string | null {
  const checks: Array<[boolean, string]> = [
    [typeof record.todoId === 'string' && record.todoId !== '', 'todoId is required'],
    [record.type === 'desc' || record.type === 'note', "type must be 'desc' or 'note'"],
    [
      record.type !== 'note' || (typeof record.noteId === 'string' && record.noteId !== ''),
      'noteId is required for note attachments',
    ],
    [typeof record.filename === 'string' && record.filename !== '', 'filename is required'],
    [
      typeof record.contentType === 'string' && record.contentType !== '',
      'contentType is required',
    ],
    [
      typeof record.size === 'number' && Number.isFinite(record.size) && record.size > 0,
      'size must be a positive number',
    ],
  ];
  const failure = checks.find(([ok]) => !ok);
  return failure ? failure[1] : null;
}

/** Parses the multipart 'meta' JSON field into validated AttachmentDoc metadata */
function parseMetaField(raw: unknown): MetaParseResult {
  if (typeof raw !== 'string') return { error: 'meta field must be a JSON string' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: 'meta field must be valid JSON' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { error: 'meta must be a JSON object' };
  }
  const record = parsed as Record<string, unknown>;
  const error = firstMetaValidationError(record);
  if (error) return { error };
  const meta: AttachmentMeta = {
    todoId: record.todoId as string,
    type: record.type as 'desc' | 'note',
    noteId: typeof record.noteId === 'string' ? record.noteId : undefined,
    filename: record.filename as string,
    contentType: record.contentType as string,
    size: record.size as number,
  };
  if (meta.filename.includes('/') || meta.filename.includes('\\')) {
    return { error: 'filename must not contain path separators' };
  }
  return { meta };
}

/** Parses the multipart request body into metadata and file bytes */
export async function parseUploadRequest(formData: FormData): Promise<UploadParseResult> {
  const metaResult = parseMetaField(formData.get('meta'));
  if (!metaResult.meta) return metaResult;
  const file = formData.get('file');
  if (!isFileLike(file)) return { error: 'file field is required' };
  return { meta: metaResult.meta, file: new Uint8Array(await file.arrayBuffer()) };
}

/** Builds the attachment document record with the blob as a native CouchDB attachment */
function buildAttachmentRecord(
  docId: string,
  meta: AttachmentMeta,
  bytes: Uint8Array,
  rev?: string,
): AttachmentRecord {
  return {
    _id: docId,
    ...(rev ? { _rev: rev } : {}),
    todoId: meta.todoId,
    type: meta.type,
    ...(meta.noteId ? { noteId: meta.noteId } : {}),
    filename: meta.filename,
    contentType: meta.contentType,
    size: bytes.byteLength,
    createdAt: new Date().toISOString(),
    _attachments: {
      file: { content_type: meta.contentType, data: Buffer.from(bytes).toString('base64') },
    },
  };
}

/** Creates a nano scope for the user attachments database */
export function createAttachmentsScope(
  context: UserDatabaseContext,
): DocumentScope<AttachmentRecord> {
  return nano(config.couchdb.url).db.use<AttachmentRecord>(context.attachmentsDatabaseName);
}

/** Fetches an attachment metadata document, returns null when missing */
export async function fetchAttachmentRecord(
  scope: DocumentScope<AttachmentRecord>,
  docId: string,
): Promise<AttachmentRecord | null> {
  try {
    return (await scope.get(docId)) as AttachmentRecord;
  } catch (error: unknown) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

/** Downloads the raw attachment blob from CouchDB, returns null when missing */
export async function fetchAttachmentBlob(
  context: UserDatabaseContext,
  docId: string,
): Promise<BlobFetchResult> {
  const url = `${context.attachmentsDatabaseUrl}/${encodeURIComponent(docId)}/file`;
  const headers: Record<string, string> = {};
  const authHeader = config.getCouchDbAuthHeader();
  if (authHeader) headers['Authorization'] = authHeader;
  const response = await fetch(url, { headers });
  if (response.status === 404) return { notFound: true };
  if (!response.ok) return { error: `Attachment fetch failed with status ${response.status}` };
  return {
    file: {
      bytes: await response.arrayBuffer(),
      contentType: response.headers.get('Content-Type') ?? 'application/octet-stream',
    },
  };
}

/** Validates upload size/type limits via the shared attachment validation helpers */
export function checkAttachmentLimits(
  meta: AttachmentMeta,
  bytes: Uint8Array,
): AttachmentValidationResult {
  return validateAttachment(bytes.byteLength, meta.contentType);
}

/** Stores a validated upload, preserving the existing revision when overwriting */
export async function storeUpload(
  scope: DocumentScope<AttachmentRecord>,
  meta: AttachmentMeta,
  bytes: Uint8Array,
): Promise<AttachmentUploadResult> {
  const docId = buildAttachmentDocId(meta.todoId, meta.type, meta.filename, meta.noteId);
  const existing = await fetchAttachmentRecord(scope, docId);
  const result = await scope.insert(buildAttachmentRecord(docId, meta, bytes, existing?._rev));
  return { docId: result.id, rev: result.rev };
}
