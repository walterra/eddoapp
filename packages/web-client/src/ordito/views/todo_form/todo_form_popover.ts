/**
 * Anchored add-todo popover: opens the ordito add-todo form portalled
 * under an anchor element, mirroring the React `AddTodoPopover`
 * (`src/components/add_todo_popover.tsx`). Positioning comes from
 * `@orditojs/ui-components`' `popover()` (anchor-relative with collision
 * flipping, bottom-start like the React floating-ui placement); outside-
 * click and Escape dismissal come from `attachPopoverDismiss` (the kit's
 * popover does not dismiss — see the filed issue). The title input takes
 * focus on open, like the React form's `autoFocus`.
 */

import type { FormApi, TemplateResult } from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import { attachPopoverDismiss, type PopoverDismissHandle } from './popover_dismiss';
import type { TodoFormValues } from './todo_form_schema';
import { todoFormView, type TodoFormHandles } from './todo_form_view';

/** Options for {@link openTodoFormPopover}. */
export interface TodoFormPopoverOptions {
  /** The element the popover anchors under (the "+" trigger). */
  anchor: Element;
  /** IANA timezone for date defaults; caller supplies it (see TodoFormViewOptions). */
  timeZone?: string;
  /** Fixed parent todo (subtask creation). */
  parentTodo?: { _id: string; context?: string };
  /** Submit button label. Defaults to 'Add'. */
  submitLabel?: string;
  /** Called when the popover closes — dismiss, cancel or successful submit. */
  onClose?: () => void;
  /** Called with the created todo after a successful submit. */
  onSuccess?: (todo: Todo) => void;
}

/** Handle for a live popover; {@link close} is idempotent. */
export interface TodoFormPopoverHandle {
  /** Close the popover and notify onClose (idempotent). */
  close(): void;
  /** Whether the popover is still open. */
  readonly open: boolean;
  /** The portalled popover element (null once closed). */
  readonly element: Element | null;
  /** The form instance behind the rendered fields. */
  readonly form: FormApi<TodoFormValues> | undefined;
}

/**
 * Focuses the title input — the form's first field control.
 *
 * `field()` forwards no autofocus and exposes no control handle
 * (walterra/ordito#94), so the popover focuses the first field's input
 * after the portal lands.
 */
export function focusTitleInput(root: Element): boolean {
  const title = root.querySelector<HTMLInputElement>('.oc-field__input');
  if (!title) return false;
  title.focus();
  return true;
}

/** Collector whose only entry is the form instance. */
function createFormCollector(): {
  handles: { form?: FormApi<TodoFormValues> };
  collect<K extends keyof TodoFormHandles>(name: K, value: TodoFormHandles[K]): void;
} {
  const handles: { form?: FormApi<TodoFormValues> } = {};
  return {
    handles,
    collect: (name, value) => {
      handles[name] = value;
    },
  };
}

/**
 * Opens the add-todo form as a popover anchored under `options.anchor`.
 *
 * @param options anchor, form options and close/success callbacks
 * @return handle to close the popover and read its form
 */
export function openTodoFormPopover(options: TodoFormPopoverOptions): TodoFormPopoverHandle {
  const collector = createFormCollector();
  let dismiss: PopoverDismissHandle | undefined;

  const close = (): void => {
    if (overlay.disposed) return;
    dismiss?.detach();
    dismiss = undefined;
    overlay.dispose();
    options.onClose?.();
  };

  const content: TemplateResult = todoFormView({
    timeZone: options.timeZone,
    parentTodo: options.parentTodo,
    submitLabel: options.submitLabel,
    onSuccess: (todo) => {
      close();
      options.onSuccess?.(todo);
    },
    onCancel: close,
  })(collector);

  const overlay = popover({ anchor: options.anchor, content, placement: 'bottom-start' });
  dismiss = attachPopoverDismiss(overlay.element, close);
  focusTitleInput(overlay.element);

  return {
    close,
    get open(): boolean {
      return !overlay.disposed;
    },
    get element(): Element | null {
      return overlay.disposed ? null : overlay.element;
    },
    get form(): FormApi<TodoFormValues> | undefined {
      return collector.handles.form;
    },
  };
}
