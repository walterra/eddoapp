/**
 * REST client for the attachments API.
 * Attachment documents and blobs live in the server-side attachments database.
 */
import type { AttachmentDoc, AttachmentType } from '@eddo/core-shared';

import { apiRequest, getAuthToken } from './http';

/** Result of an attachment upload */
export interface AttachmentUploadResult {
  /** Attachment document ID */
  docId: string;
  /** CouchDB revision of the stored document */
  rev: string;
}

/** Response of the attachment list endpoint. */
export interface AttachmentListResponse {
  attachments: AttachmentDoc[];
}

/** Parameters for an attachment upload */
export interface UploadAttachmentParams {
  /** Attachment document ID */
  docId: string;
  /** Parent todo ID */
  todoId: string;
  /** Attachment type ('desc' for description, 'note' for note) */
  type: AttachmentType;
  /** Note ID (required when type is 'note') */
  noteId?: string;
  /** File to upload */
  file: File;
}

/** Encodes an attachment document ID for use in a URL path. */
function encodeDocId(docId: string): string {
  return docId
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

/**
 * Lists attachment metadata documents for a todo.
 *
 * @param todoId parent todo ID
 * @return attachment documents
 */
export async function listAttachmentDocs(todoId: string): Promise<readonly AttachmentDoc[]> {
  const params = new URLSearchParams({ todoId });
  const response = await apiRequest<AttachmentListResponse>(
    `/api/attachments?${params.toString()}`,
  );
  return response.attachments;
}

/**
 * Fetches attachment metadata for a document.
 *
 * @param docId attachment document ID
 * @return attachment metadata
 */
export async function fetchAttachmentDoc(docId: string): Promise<AttachmentDoc> {
  return apiRequest<AttachmentDoc>(`/api/attachments/${encodeDocId(docId)}`);
}

/**
 * Downloads an attachment blob.
 *
 * @param docId attachment document ID
 * @return the file content
 */
export async function fetchAttachmentFile(docId: string): Promise<Blob> {
  const token = getAuthToken();
  const response = await fetch(`/api/attachments/${encodeDocId(docId)}/file`, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
  if (!response.ok) {
    throw new Error(`Attachment download failed with status ${response.status}`);
  }
  return response.blob();
}

/**
 * Uploads an attachment file.
 *
 * @param params upload parameters including metadata and file
 * @return document ID and revision of the stored attachment
 */
export async function uploadAttachment(
  params: UploadAttachmentParams,
): Promise<AttachmentUploadResult> {
  const meta = {
    todoId: params.todoId,
    type: params.type,
    noteId: params.noteId,
    filename: params.file.name,
    contentType: params.file.type,
    size: params.file.size,
  };
  const formData = new FormData();
  formData.set('meta', JSON.stringify(meta));
  formData.set('file', params.file);

  return apiRequest<AttachmentUploadResult>(`/api/attachments/${encodeDocId(params.docId)}`, {
    method: 'PUT',
    body: formData,
  });
}

/**
 * Deletes an attachment document with its blob.
 *
 * @param docId attachment document ID
 */
export async function deleteAttachment(docId: string): Promise<void> {
  await apiRequest<{ status: string }>(`/api/attachments/${encodeDocId(docId)}`, {
    method: 'DELETE',
  });
}
