/**
 * Flyout state: module-level signals and actions (the filter_bar_state /
 * auth_state pattern).
 *
 * Port of the React TodoFlyoutProvider (hooks/use_todo_flyout.tsx) plus the
 * flyout's local editor concerns: which todo is open, view/edit mode, and
 * the attachment list of the open todo. The open todo itself is not copied
 * into state — the panel reads the keyed todo-by-id resource
 * (ordito/parent_child_resources.ts), so the changes bridge keeps it fresh
 * and openTodo seeds the cache from the passed todo object.
 *
 * INTEGRATION CONTRACT: hosts open the flyout through openFlyout()/
 * openTodoInEdit()/openTodoById() (board card titles, table row actions,
 * graph nodes, audit sidebar). The mount (flyout_view.ts) reacts to
 * openTodoId; nothing else needs to re-render.
 */

import { signal, updateResource, type Signal } from '@orditojs/core';

import type { AttachmentDoc, Todo } from '@eddo/core-shared';

import { listAttachmentDocs } from '../../../api/attachments_api';
import { deleteAttachmentMutation, uploadAttachmentMutation } from '../../../hooks/use_attachment';
import { todoByIdKey } from '../../parent_child_resources';

/** Flyout presentation mode. */
export type FlyoutMode = 'view' | 'edit';

/** Reactive flyout state and actions. */
export interface FlyoutState {
  readonly openTodoId: Signal<string | null>;
  readonly mode: Signal<FlyoutMode>;
  readonly attachmentDocs: Signal<readonly AttachmentDoc[]>;
  readonly attachmentsBusy: Signal<boolean>;
  /** Opens the flyout in view mode, seeding the todo-by-id cache. */
  openTodo(todo: Todo, mode?: FlyoutMode): void;
  /** Opens the flyout directly in edit mode. */
  openTodoInEdit(todo: Todo): void;
  /** Opens the flyout for a todo id; the panel loads it via the resource. */
  openTodoById(todoId: string, mode?: FlyoutMode): void;
  closeFlyout(): void;
  toggleMode(): void;
  /** Reloads the open todo's attachment documents. */
  refreshAttachments(): Promise<void>;
  /** Uploads a description attachment for the open todo. */
  uploadAttachment(file: File): Promise<void>;
  /** Deletes one attachment document of the open todo. */
  removeAttachment(docId: string): Promise<void>;
}

/** Resets the attachment list state (called whenever the open todo changes). */
function resetAttachments(docs: Signal<readonly AttachmentDoc[]>, busy: Signal<boolean>): void {
  docs.set([]);
  busy.set(false);
}

/** Builds the open/close actions shared by every open path. */
function createOpenActions(
  openTodoId: Signal<string | null>,
  mode: Signal<FlyoutMode>,
  docs: Signal<readonly AttachmentDoc[]>,
  busy: Signal<boolean>,
): Pick<
  FlyoutState,
  'openTodo' | 'openTodoInEdit' | 'openTodoById' | 'closeFlyout' | 'toggleMode'
> {
  const open = (todo: Todo, nextMode: FlyoutMode): void => {
    updateResource(todoByIdKey(todo._id), () => todo);
    resetAttachments(docs, busy);
    mode.set(nextMode);
    openTodoId.set(todo._id);
  };
  return {
    openTodo: (todo, nextMode = 'view') => open(todo, nextMode),
    openTodoInEdit: (todo) => open(todo, 'edit'),
    openTodoById: (todoId, nextMode = 'view') => {
      resetAttachments(docs, busy);
      mode.set(nextMode);
      openTodoId.set(todoId);
    },
    closeFlyout: (): void => {
      openTodoId.set(null);
      mode.set('view');
      resetAttachments(docs, busy);
    },
    toggleMode: (): void => mode.set(mode() === 'view' ? 'edit' : 'view'),
  };
}

/** Creates the attachment actions over the module mutation factories. */
function createAttachmentActions(
  openTodoId: Signal<string | null>,
  docs: Signal<readonly AttachmentDoc[]>,
  busy: Signal<boolean>,
): Pick<FlyoutState, 'refreshAttachments' | 'uploadAttachment' | 'removeAttachment'> {
  const upload = uploadAttachmentMutation();
  const remove = deleteAttachmentMutation();
  const refresh = async (): Promise<void> => {
    const todoId = openTodoId();
    if (!todoId) return;
    busy.set(true);
    try {
      docs.set(await listAttachmentDocs(todoId));
    } catch (err) {
      console.error('Failed to list attachments:', err);
    } finally {
      busy.set(false);
    }
  };
  return {
    refreshAttachments: refresh,
    uploadAttachment: async (file: File): Promise<void> => {
      const todoId = openTodoId();
      if (!todoId) return;
      await upload.run({ autoCompress: true, file, todoId, type: 'desc' });
      await refresh();
    },
    removeAttachment: async (docId: string): Promise<void> => {
      await remove.run({ docId });
      await refresh();
    },
  };
}

/** Creates the state singleton: signals plus bound action closures. */
export function createFlyoutState(): FlyoutState {
  const openTodoId = signal<string | null>(null);
  const mode = signal<FlyoutMode>('view');
  const docs = signal<readonly AttachmentDoc[]>([]);
  const busy = signal<boolean>(false);
  const actions = {
    ...createOpenActions(openTodoId, mode, docs, busy),
    ...createAttachmentActions(openTodoId, docs, busy),
  };
  // Every open path reloads the attachment list for the newly opened todo.
  const refresh = actions.refreshAttachments;
  return {
    openTodoId,
    mode,
    attachmentDocs: docs,
    attachmentsBusy: busy,
    ...actions,
    openTodo: (todo, nextMode) => {
      actions.openTodo(todo, nextMode);
      void refresh();
    },
    openTodoInEdit: (todo) => {
      actions.openTodoInEdit(todo);
      void refresh();
    },
    openTodoById: (todoId, nextMode) => {
      actions.openTodoById(todoId, nextMode);
      void refresh();
    },
  };
}

/** The module-level state singleton shared by every mount. */
export const flyout: FlyoutState = createFlyoutState();

/**
 * Opens a todo in the global flyout.
 *
 * @param todo the todo to show
 * @param mode presentation mode; defaults to 'view'
 */
export function openFlyout(todo: Todo, mode: FlyoutMode = 'view'): void {
  flyout.openTodo(todo, mode);
}

/** Restores the singleton to its closed defaults. For tests and teardown. */
export function resetFlyoutState(state: FlyoutState = flyout): void {
  state.closeFlyout();
}
