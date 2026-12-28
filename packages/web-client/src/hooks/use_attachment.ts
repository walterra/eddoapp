/**
 * Hook for managing attachments stored in the server-side attachments
 * database. Attachment documents are independent of todo updates; upload
 * and delete run through ordito mutations for pending/error tracking.
 */

import { mutation, type Mutation } from '@orditojs/core';
import { useCallback, useMemo } from 'react';

import {
  buildAttachmentDocId,
  parseAttachmentDocId,
  validateAttachment,
  type AttachmentDoc,
  type AttachmentType,
  type AttachmentValidationResult,
} from '@eddo/core-shared';

import {
  deleteAttachment as deleteAttachmentFile,
  listAttachmentDocs as fetchAttachmentDocs,
  fetchAttachmentFile,
  uploadAttachment as uploadAttachmentFile,
} from '../api/attachments_api';
import { generateHashedFilename } from '../utils/file_hash';
import { compressImage } from '../utils/image_compression';
import { useReactMutation } from './use_mutation_compat';

/** Result of an attachment upload operation */
export interface UploadAttachmentResult {
  /** Attachment document ID */
  docId: string;
  /** Hashed filename (e.g., "a1b2c3d4e5f6.png") */
  filename: string;
  /** Original filename before hashing */
  originalFilename: string;
  /** MIME type */
  contentType: string;
  /** Size in bytes */
  size: number;
  /** Original size before compression (if compressed) */
  originalSize?: number;
  /** Whether the file was compressed */
  wasCompressed: boolean;
}

/** Parameters for uploading an attachment */
export interface UploadAttachmentParams {
  /** Todo document ID */
  todoId: string;
  /** File to upload */
  file: File;
  /** Attachment type ('desc' for description, 'note' for note) */
  type: AttachmentType;
  /** Note ID (required if type is 'note') */
  noteId?: string;
  /** Whether to auto-compress images (default: true) */
  autoCompress?: boolean;
}

/** Parameters for deleting an attachment */
export interface DeleteAttachmentParams {
  /** Attachment document ID */
  docId: string;
}

/** Parameters for fetching an attachment */
export interface GetAttachmentParams {
  /** Attachment document ID */
  docId: string;
}

/** Prepared upload file with hashed name and compression metadata */
interface PreparedFile {
  file: File;
  originalName: string;
  wasCompressed: boolean;
  originalSize?: number;
}

/** Compresses file if enabled and generates hashed filename */
async function prepareFileForUpload(file: File, autoCompress: boolean): Promise<PreparedFile> {
  // First compress if needed
  const compressed = autoCompress ? await compressImage(file) : { file, wasCompressed: false };

  // Generate content-based hash filename
  const hashedName = await generateHashedFilename(compressed.file);

  // Create new file with hashed name
  const hashedFile = new File([compressed.file], hashedName, { type: compressed.file.type });

  return {
    file: hashedFile,
    originalName: file.name,
    wasCompressed: compressed.wasCompressed,
    originalSize: compressed.wasCompressed
      ? (compressed as { originalSize?: number }).originalSize
      : undefined,
  };
}

/** Uploads an attachment with auto-compression and hashed filename. */
async function uploadAttachmentFileFn({
  todoId,
  file,
  type,
  noteId,
  autoCompress = true,
}: UploadAttachmentParams): Promise<UploadAttachmentResult> {
  const prepared = await prepareFileForUpload(file, autoCompress);
  const validation = validateAttachment(prepared.file.size, prepared.file.type);
  if (!validation.valid) throw new Error(validation.error);

  const docId = buildAttachmentDocId(todoId, type, prepared.file.name, noteId);
  await uploadAttachmentFile({ docId, todoId, type, noteId, file: prepared.file });

  return {
    docId,
    filename: prepared.file.name,
    originalFilename: prepared.originalName,
    contentType: prepared.file.type,
    size: prepared.file.size,
    originalSize: prepared.originalSize,
    wasCompressed: prepared.wasCompressed,
  };
}

/** Creates the upload mutation for attachments with auto-compression. */
export function uploadAttachmentMutation(): Mutation<
  UploadAttachmentParams,
  UploadAttachmentResult
> {
  return mutation(uploadAttachmentFileFn, { key: 'attachment:upload' });
}

/** Creates the delete mutation for attachments. */
export function deleteAttachmentMutation(): Mutation<DeleteAttachmentParams, void> {
  return mutation(
    async ({ docId }) => {
      await deleteAttachmentFile(docId);
    },
    { key: 'attachment:delete' },
  );
}

/** Imperative attachment read helpers (fetch/list/delete-all). */
function useAttachmentReads() {
  const getAttachment = useCallback(async ({ docId }: GetAttachmentParams): Promise<Blob> => {
    return fetchAttachmentFile(docId);
  }, []);

  const listAttachments = useCallback(async (todoId: string): Promise<readonly string[]> => {
    const docs = await fetchAttachmentDocs(todoId);
    return docs.map((doc) => doc._id);
  }, []);

  const listAttachmentDocs = useCallback(
    async (todoId: string): Promise<readonly AttachmentDoc[]> => fetchAttachmentDocs(todoId),
    [],
  );

  const deleteAllForTodo = useCallback(
    async (todoId: string): Promise<void> => {
      const docIds = await listAttachments(todoId);
      for (const docId of docIds) {
        try {
          await deleteAttachmentFile(docId);
        } catch {
          // Ignore individual deletion errors
        }
      }
    },
    [listAttachments],
  );

  const validate = useCallback((file: File): AttachmentValidationResult => {
    return validateAttachment(file.size, file.type);
  }, []);

  return { getAttachment, listAttachments, listAttachmentDocs, deleteAllForTodo, validate };
}

/**
 * Hook for managing attachments stored server-side.
 * Provides upload (with auto-compression), delete, get, and list operations.
 */
export function useAttachment() {
  const uploadSource = useMemo(() => uploadAttachmentMutation(), []);
  const deleteSource = useMemo(() => deleteAttachmentMutation(), []);

  const uploadMutation = useReactMutation<UploadAttachmentParams, UploadAttachmentResult>(
    uploadSource,
  );
  const deleteMutation = useReactMutation<DeleteAttachmentParams, void>(deleteSource);
  const { getAttachment, listAttachments, listAttachmentDocs, deleteAllForTodo, validate } =
    useAttachmentReads();

  return useMemo(
    () => ({
      uploadAttachment: uploadMutation,
      deleteAttachment: deleteMutation,
      getAttachment,
      listAttachments,
      listAttachmentDocs,
      deleteAllForTodo,
      validate,
      isUploading: uploadMutation.isPending,
      isDeleting: deleteMutation.isPending,
      uploadError: uploadMutation.error,
      deleteError: deleteMutation.error,
    }),
    [
      uploadMutation,
      deleteMutation,
      getAttachment,
      listAttachments,
      listAttachmentDocs,
      deleteAllForTodo,
      validate,
    ],
  );
}

// Re-export for convenience
export { parseAttachmentDocId };
