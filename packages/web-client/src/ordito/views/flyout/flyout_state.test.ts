/**
 * Tests for the ordito flyout state singleton: open paths, mode handling,
 * close, and the attachment list lifecycle over the mocked attachment API.
 */
import { clearResourceCache } from '@orditojs/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { todoByIdResource } from '../../parent_child_resources';

vi.mock('../../../api/attachments_api', () => ({
  listAttachmentDocs: vi.fn(async (todoId: string) => [
    {
      _id: `${todoId}/desc/a1b2c3d4.png`,
      contentType: 'image/png',
      createdAt: '2026-01-01T00:00:00.000Z',
      filename: 'a1b2c3d4.png',
      size: 2048,
      todoId,
      type: 'desc',
    },
  ]),
  uploadAttachment: vi.fn(async (): Promise<void> => undefined),
  deleteAttachment: vi.fn(async (): Promise<void> => undefined),
  fetchAttachmentFile: vi.fn(async (): Promise<Blob> => new Blob()),
}));

vi.mock('../../../utils/file_hash', () => ({
  generateHashedFilename: vi.fn(async (file: File): Promise<string> => `hashed-${file.name}`),
  generateFileHash: vi.fn(async (): Promise<string> => 'abc123'),
}));

vi.mock('../../../utils/image_compression', () => ({
  compressImage: vi.fn(async (file: File) => ({ file, wasCompressed: false })),
}));

import { listAttachmentDocs } from '../../../api/attachments_api';
import { createFlyoutState, flyout, openFlyout, resetFlyoutState } from './flyout_state';

/** Builds a minimal todo fixture. */
function makeTodo(overrides: Partial<Todo> = {}): Todo {
  return {
    _id: 't1',
    _rev: '1-abc',
    active: {},
    blockedBy: [],
    completed: null,
    context: 'private',
    description: '',
    due: '2026-12-28',
    externalId: null,
    link: null,
    metadata: {},
    notes: [],
    parentId: null,
    repeat: null,
    scheduledTime: null,
    scheduledTimeZone: null,
    tags: [],
    title: 'Buy milk',
    version: 'alpha4',
    ...overrides,
  };
}

beforeEach(() => {
  clearResourceCache();
  resetFlyoutState();
  vi.mocked(listAttachmentDocs).mockClear();
});

describe('flyout state', () => {
  it('opens a todo in view mode and seeds the todo-by-id resource', () => {
    const todo = makeTodo();
    flyout.openTodo(todo);

    expect(flyout.openTodoId()).toBe('t1');
    expect(flyout.mode()).toBe('view');
    expect(todoByIdResource('t1').peek().data?._id).toBe('t1');
  });

  it('openTodoInEdit opens in edit mode', () => {
    flyout.openTodoInEdit(makeTodo());
    expect(flyout.openTodoId()).toBe('t1');
    expect(flyout.mode()).toBe('edit');
  });

  it('openTodoById sets the id without a seeded todo', () => {
    flyout.openTodoById('t9');
    expect(flyout.openTodoId()).toBe('t9');
    expect(todoByIdResource('t9').peek().data).toBeUndefined();
  });

  it('closeFlyout clears the open id and resets mode', () => {
    flyout.openTodoInEdit(makeTodo());
    flyout.closeFlyout();
    expect(flyout.openTodoId()).toBeNull();
    expect(flyout.mode()).toBe('view');
  });

  it('toggleMode flips view and edit', () => {
    flyout.openTodo(makeTodo());
    flyout.toggleMode();
    expect(flyout.mode()).toBe('edit');
    flyout.toggleMode();
    expect(flyout.mode()).toBe('view');
  });

  it('openFlyout helper opens through the singleton', () => {
    openFlyout(makeTodo());
    expect(flyout.openTodoId()).toBe('t1');
  });

  it('resetFlyoutState closes a custom state', () => {
    const state = createFlyoutState();
    state.openTodo(makeTodo());
    resetFlyoutState(state);
    expect(state.openTodoId()).toBeNull();
  });
});

describe('flyout attachments', () => {
  it('refreshAttachments loads the open todo documents', async () => {
    flyout.openTodo(makeTodo());
    await flyout.refreshAttachments();
    expect(listAttachmentDocs).toHaveBeenCalledWith('t1');
    expect(flyout.attachmentDocs()).toHaveLength(1);
    expect(flyout.attachmentDocs()[0]?._id).toBe('t1/desc/a1b2c3d4.png');
  });

  it('uploadAttachment uploads and refreshes the list', async () => {
    flyout.openTodo(makeTodo());
    await flyout.uploadAttachment(new File(['x'], 'x.png', { type: 'image/png' }));
    expect(listAttachmentDocs).toHaveBeenCalled();
    expect(flyout.attachmentDocs()).toHaveLength(1);
  });

  it('removeAttachment deletes and refreshes the list', async () => {
    flyout.openTodo(makeTodo());
    await flyout.removeAttachment('t1/desc/a1b2c3d4.png');
    expect(listAttachmentDocs).toHaveBeenCalled();
  });
});
