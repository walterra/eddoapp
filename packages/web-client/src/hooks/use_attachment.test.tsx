/**
 * Tests for the attachment hook backed by the server attachments API.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AttachmentDoc } from '@eddo/core-shared';

import {
  deleteAttachment,
  fetchAttachmentFile,
  listAttachmentDocs,
  uploadAttachment,
} from '../api/attachments_api';
import { useAttachment } from './use_attachment';

vi.mock('../api/attachments_api', () => ({
  uploadAttachment: vi.fn(),
  deleteAttachment: vi.fn(),
  fetchAttachmentFile: vi.fn(),
  listAttachmentDocs: vi.fn(),
}));

vi.mock('../utils/image_compression', () => ({
  compressImage: vi.fn(async (file: File) => ({ file, wasCompressed: false })),
}));

vi.mock('../utils/file_hash', () => ({
  generateHashedFilename: vi.fn(async () => 'a1b2c3d4.png'),
}));

const mockedUpload = vi.mocked(uploadAttachment);
const mockedDelete = vi.mocked(deleteAttachment);
const mockedFetchFile = vi.mocked(fetchAttachmentFile);
const mockedListDocs = vi.mocked(listAttachmentDocs);

/** Builds a test attachment document. */
function makeAttachmentDoc(docId: string): AttachmentDoc {
  return {
    _id: docId,
    todoId: 'todo-1',
    type: 'desc',
    filename: 'a1b2c3d4.png',
    contentType: 'image/png',
    size: 1024,
    createdAt: '2026-01-05T10:00:00.000Z',
  };
}

/** Builds a PNG test file. */
function makeFile(name = 'photo.png', type = 'image/png'): File {
  return new File([new Uint8Array([1, 2, 3, 4])], name, { type });
}

/** Builds a wrapper component providing a fresh QueryClient. */
function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('useAttachment upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('compresses, hashes, and uploads through the API', async () => {
    mockedUpload.mockResolvedValue({ docId: 'todo-1/desc/a1b2c3d4.png', rev: '2-x' });
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAttachment(), {
      wrapper: createWrapper(queryClient),
    });

    const upload = await result.current.uploadAttachment.mutateAsync({
      todoId: 'todo-1',
      file: makeFile('photo.png'),
      type: 'desc',
    });

    expect(mockedUpload).toHaveBeenCalledWith({
      docId: 'todo-1/desc/a1b2c3d4.png',
      todoId: 'todo-1',
      type: 'desc',
      noteId: undefined,
      file: expect.any(File),
    });
    expect(upload.docId).toBe('todo-1/desc/a1b2c3d4.png');
    expect(upload.filename).toBe('a1b2c3d4.png');
    expect(upload.originalFilename).toBe('photo.png');
    expect(upload.wasCompressed).toBe(false);
  });

  it('rejects invalid files before uploading', async () => {
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAttachment(), {
      wrapper: createWrapper(queryClient),
    });

    await expect(
      result.current.uploadAttachment.mutateAsync({
        todoId: 'todo-1',
        file: makeFile('virus.exe', 'application/x-msdownload'),
        type: 'desc',
      }),
    ).rejects.toThrow(/Content type not allowed/);

    expect(mockedUpload).not.toHaveBeenCalled();
  });
});

describe('useAttachment delete', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('deletes through the API', async () => {
    mockedDelete.mockResolvedValue(undefined);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAttachment(), {
      wrapper: createWrapper(queryClient),
    });

    await result.current.deleteAttachment.mutateAsync({ docId: 'todo-1/desc/a.png' });

    expect(mockedDelete).toHaveBeenCalledWith('todo-1/desc/a.png');
  });

  it('deleteAllForTodo removes each attachment and ignores individual errors', async () => {
    mockedListDocs.mockResolvedValue([
      makeAttachmentDoc('todo-1/desc/a.png'),
      makeAttachmentDoc('todo-1/desc/b.png'),
    ]);
    mockedDelete.mockRejectedValueOnce(new Error('gone'));
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAttachment(), {
      wrapper: createWrapper(queryClient),
    });

    await result.current.deleteAllForTodo('todo-1');

    expect(mockedDelete).toHaveBeenCalledTimes(2);
  });
});

describe('useAttachment reads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('getAttachment downloads the blob through the API', async () => {
    const blob = new Blob(['data'], { type: 'image/png' });
    mockedFetchFile.mockResolvedValue(blob);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAttachment(), {
      wrapper: createWrapper(queryClient),
    });

    const downloaded = await result.current.getAttachment({ docId: 'todo-1/desc/a.png' });

    expect(mockedFetchFile).toHaveBeenCalledWith('todo-1/desc/a.png');
    expect(downloaded).toBe(blob);
  });

  it('listAttachments returns document ids', async () => {
    mockedListDocs.mockResolvedValue([
      makeAttachmentDoc('todo-1/desc/a.png'),
      makeAttachmentDoc('todo-1/desc/b.png'),
    ]);
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAttachment(), {
      wrapper: createWrapper(queryClient),
    });

    const ids = await result.current.listAttachments('todo-1');
    expect(ids).toEqual(['todo-1/desc/a.png', 'todo-1/desc/b.png']);
  });

  it('validate delegates to the shared validator', () => {
    const queryClient = new QueryClient();
    const { result } = renderHook(() => useAttachment(), {
      wrapper: createWrapper(queryClient),
    });

    expect(result.current.validate(makeFile())).toEqual({ valid: true });
    expect(result.current.validate(makeFile('x.exe', 'application/x-msdownload')).valid).toBe(
      false,
    );
  });
});
