/**
 * The ordito todo flyout: drawer shell, per-todo body lifecycle, footer
 * actions and the unsaved-changes dialog.
 *
 * The drawer portals into document.body (React parity: the flyout escaped
 * the page layout via createPortal). The body rebuilds when the open todo
 * id, the mode, or (view mode) the todo revision changes — each build
 * lives in its own kernel scope, so switching todos disposes the previous
 * editor form. View-mode rebuilds on a revision bump keep in-flyout
 * mutations (notes, attachments) visible; edit-mode rebuild keys exclude
 * the revision so in-progress edits survive background refreshes.
 */

import {
  computed,
  effect,
  effectScope,
  html,
  mount as mountTemplate,
  portal,
  signal,
  type Scope,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { modal } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import { auditedDeleteTodoMutation } from '../../../hooks/use_audited_todo_mutations';
import { todoByIdResource } from '../../parent_child_resources';
import { filterBar } from '../filter_bar/filter_bar_state';
import { openTodoFormPopover } from '../todo_form/todo_form_popover';

import { attachmentsSection } from './flyout_attachments';
import { flyoutAuditRef } from './flyout_audit_log';
import { auditSection } from './flyout_audit_section';
import { createFlyoutEditor } from './flyout_form';
import { flyout } from './flyout_state';
import { todoViewFields } from './flyout_view_fields';

/** Pending guarded action stored while the unsaved dialog is up. */
type PendingAction = 'close' | 'view' | null;

/** Guarded navigation: run the action, or raise the dialog when dirty. */
interface FlyoutGuards {
  readonly dialogOpen: Signal<boolean>;
  guard(action: Exclude<PendingAction, null>): void;
  toggle(): void;
  discard(): void;
  keepEditing(): void;
  noteDirty(dirty: (() => boolean) | undefined): void;
}

/** Creates the dialog + guard state over a mutable current-dirty ref. */
function createGuards(): FlyoutGuards {
  const dialogOpen = signal<boolean>(false);
  const pending = signal<PendingAction>(null);
  let currentDirty: (() => boolean) | undefined;

  const apply = (action: Exclude<PendingAction, null>): void => {
    if (action === 'close') flyout.closeFlyout();
    else flyout.mode.set('view');
  };
  const isDirty = (): boolean => currentDirty?.() ?? false;

  return {
    dialogOpen,
    guard: (action): void => {
      if (flyout.mode() === 'edit' && isDirty()) {
        pending.set(action);
        dialogOpen.set(true);
        return;
      }
      apply(action);
    },
    toggle: (): void => {
      if (flyout.mode() === 'edit' && isDirty()) {
        pending.set('view');
        dialogOpen.set(true);
        return;
      }
      flyout.toggleMode();
    },
    discard: (): void => {
      dialogOpen.set(false);
      const action = pending();
      pending.set(null);
      if (action !== null) apply(action);
    },
    keepEditing: (): void => {
      dialogOpen.set(false);
      pending.set(null);
    },
    noteDirty: (dirty): void => {
      currentDirty = dirty;
    },
  };
}

/** The unsaved-changes dialog body: message plus Keep Editing / Discard. */
function unsavedDialogBody(guards: FlyoutGuards): TemplateResult {
  return html`<div class="flex flex-col gap-3"
    ><p class="text-sm text-neutral-600 dark:text-neutral-400"
      >You have unsaved changes. Do you want to discard them?</p
    >
    <div class="flex justify-end gap-3"
      ><button type="button" class="oc-btn" onclick=${guards.keepEditing}>Keep Editing</button
      ><button type="button" class="oc-btn oc-btn--danger" onclick=${guards.discard}>
        Discard</button
      ></div
    ></div>
  </div>`;
}

/** The unsaved-changes dialog (kit modal over the guard state).
 *
 * The kit interpolates `children` into each opened dialog, but a lone
 * TemplateResult's nodes MOVE into the first dialog and its fragment stays
 * empty — later opens would render an empty body (the close-time disposal
 * cascade finishes the job). Rebuild the body per open instead: a computed
 * returning a FRESH array of fresh templates while the dialog is open
 * renders through the list-binding path, which re-inserts the new nodes on
 * every open and disposes the previous ones.
 */
function unsavedDialog(guards: FlyoutGuards): TemplateResult {
  const body = computed<readonly TemplateResult[]>(() =>
    guards.dialogOpen() ? [unsavedDialogBody(guards)] : [],
  );
  return html`${modal({
    children: body,
    onClose: guards.keepEditing,
    open: guards.dialogOpen,
    title: 'Unsaved Changes',
  })}`;
}

/** Deletes the open todo through the audited delete, then closes. */
async function deleteOpenTodo(todo: Todo): Promise<void> {
  try {
    await auditedDeleteTodoMutation(flyoutAuditRef).run(todo);
    flyout.closeFlyout();
  } catch (err) {
    console.error('Failed to delete todo:', err);
  }
}

/** The view-mode body: read-only fields, attachments, audit, footer. */
function viewSection(todo: Todo): TemplateResult {
  return html`<div class="flex h-full flex-col gap-6" data-testid="flyout-view"
    >${todoViewFields(todo)} ${attachmentsSection()} ${auditSection(todo)}
    <div class="mt-auto flex items-center justify-between border-t border-neutral-200 pt-4 dark:border-neutral-700"
      ><button
        type="button"
        class="oc-btn"
        onclick=${(event: MouseEvent): void => {
          openTodoFormPopover({
            anchor: event.currentTarget as Element,
            parentTodo: { _id: todo._id, context: todo.context },
            timeZone: filterBar.timeZone.peek(),
          });
        }}
        >Create subtask</button
      ><button
        type="button"
        class="oc-btn oc-btn--danger"
        onclick=${(): void => void deleteOpenTodo(todo)}
        >Delete</button
      ></div
    ></div>
  </div>`;
}

/** The edit-mode body: the createForm editor plus a Cancel action. */
function editSection(todo: Todo, guards: FlyoutGuards): TemplateResult {
  const editor = createFlyoutEditor(todo, {
    onSaved: (): void => {
      guards.noteDirty(undefined);
      flyout.mode.set('view');
    },
    onCancel: (): void => guards.guard('view'),
    timeZone: filterBar.timeZone.peek(),
  });
  guards.noteDirty(editor.isDirty);
  return html`<div class="flex h-full flex-col gap-4" data-testid="flyout-edit"
    >${editor.template}</div>
  </div>`;
}

/** Mutable body lifecycle state (rebuild scope, key, mount disposer). */
interface BodyLifecycle {
  bodyScope: Scope | undefined;
  bodyDispose: (() => void) | undefined;
  rebuildKey: string;
}

/** Clears the body mount and disposes its scope. */
function resetBody(lifecycle: BodyLifecycle, bodyEl: Element | null, guards: FlyoutGuards): void {
  lifecycle.bodyDispose?.();
  if (bodyEl !== null) bodyEl.textContent = '';
  lifecycle.bodyScope?.dispose();
  lifecycle.bodyDispose = undefined;
  lifecycle.bodyScope = undefined;
  lifecycle.rebuildKey = '';
  guards.noteDirty(undefined);
}

/** Rebuilds the body when the open todo id or mode changes. */
function rebuildBody(
  lifecycle: BodyLifecycle,
  bodyEl: Element | null,
  guards: FlyoutGuards,
): () => void {
  return (): void => {
    const id = flyout.openTodoId();
    const mode = flyout.mode();
    if (id === null || bodyEl === null) {
      resetBody(lifecycle, bodyEl, guards);
      return;
    }
    const todo = todoByIdResource(id)().data;
    if (todo === undefined) return;
    const key = mode === 'view' ? `${id}|${mode}|${todo._rev ?? ''}` : `${id}|${mode}`;
    if (key === lifecycle.rebuildKey) return;
    lifecycle.bodyDispose?.();
    bodyEl.textContent = '';
    lifecycle.bodyScope?.dispose();
    lifecycle.rebuildKey = key;
    lifecycle.bodyScope = effectScope();
    lifecycle.bodyScope.run(() => {
      const section = mode === 'view' ? viewSection(todo) : editSection(todo, guards);
      lifecycle.bodyDispose = mountTemplate(section, bodyEl);
    });
  };
}

/** The drawer shell portal (backdrop, header, body holder, dialog). */
function drawerTemplate(guards: FlyoutGuards): ReturnType<typeof portal> {
  return portal(
    html`<div
      data-testid="todo-flyout"
      class="fixed inset-0 z-40"
      hidden="${computed(() => (flyout.openTodoId() === null ? 'true' : undefined))}"
    >
      <div
        class="absolute inset-0 bg-neutral-900/50"
        onclick=${(): void => guards.guard('close')}
      ></div>
      <aside
        class="absolute top-0 right-0 flex h-screen w-[40rem] max-w-full flex-col bg-white p-4 shadow-xl dark:bg-neutral-800"
      >
        <header class="mb-4 flex items-center justify-between">
          <h2 class="text-base font-semibold text-neutral-500 dark:text-neutral-400">
            ${computed(() => (flyout.mode() === 'view' ? 'Todo Details' : 'Edit Todo'))}
          </h2>
          <div class="flex gap-2">
            <button
              type="button"
              class="oc-btn"
              data-testid="flyout-mode-toggle"
              onclick=${(): void => guards.toggle()}
            >
              ${computed(() => (flyout.mode() === 'view' ? 'Edit' : 'View'))}</button
            ><button
              type="button"
              aria-label="Close"
              class="oc-btn oc-btn--ghost"
              onclick=${(): void => guards.guard('close')}
            >
              ✕
            </button>
          </div>
        </header>
        <div class="flex-1 overflow-y-auto" data-testid="flyout-body"></div>
      </aside>
      ${unsavedDialog(guards)}
    </div>`,
    { target: document.body },
  );
}

/** Mounts the flyout into document.body; returns the full teardown. */
export function mountTodoFlyout(): () => void {
  const scope = effectScope();
  let teardown: () => void = (): void => undefined;

  scope.run(() => {
    const guards = createGuards();
    const lifecycle: BodyLifecycle = {
      bodyScope: undefined,
      bodyDispose: undefined,
      rebuildKey: '',
    };

    const drawer = drawerTemplate(guards);

    const bodyHolder = drawer.nodes[0];
    const bodyEl =
      bodyHolder instanceof Element
        ? bodyHolder.querySelector('[data-testid="flyout-body"]')
        : null;

    const effectRef = effect(rebuildBody(lifecycle, bodyEl, guards));

    teardown = (): void => {
      effectRef.dispose();
      resetBody(lifecycle, bodyEl, guards);
      drawer.dispose();
    };
  });

  return (): void => {
    scope.dispose();
    teardown();
  };
}
