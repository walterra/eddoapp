/**
 * Anchored add-todo popover: opens the ordito add-todo form portalled
 * under an anchor element, mirroring the React `AddTodoPopover`
 * (`src/components/add_todo_popover.tsx`). Positioning comes from
 * `@orditojs/ui-components`' `popover()` (anchor-relative with collision
 * flipping, bottom-start like the React floating-ui placement); outside-
 * click and Escape dismissal are the kit's built-in overlay dismissal
 * (@orditojs/core 0.11.0) forwarded through `popover()`. The title input
 * takes focus on open via `field()`'s forwarded autofocus/ref, like the
 * React form's `autoFocus`.
 */

import type { FormApi, TemplateResult } from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import type { TodoFormValues } from './todo_form_schema';
import { ensureTodoFormStyles } from './todo_form_styles';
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
 * The `oc-todo-popover` class (todo_form_styles.ts) constrains the popover
 * to the React reference's compact 320px width.
 *
 * @param options anchor, form options and close/success callbacks
 * @return handle to close the popover and read its form
 */
export function openTodoFormPopover(options: TodoFormPopoverOptions): TodoFormPopoverHandle {
  ensureTodoFormStyles();
  const collector = createFormCollector();

  const close = (): void => {
    if (overlay.disposed) return;
    overlay.dispose();
    options.onClose?.();
  };

  const content: TemplateResult = todoFormView({
    timeZone: options.timeZone,
    parentTodo: options.parentTodo,
    submitLabel: options.submitLabel,
    autofocusTitle: true,
    onSuccess: (todo) => {
      close();
      options.onSuccess?.(todo);
    },
    onCancel: close,
  })(collector);

  const overlay = popover({
    anchor: options.anchor,
    content,
    class: 'oc-todo-popover',
    placement: 'bottom-start',
    dismissOnOutsideClick: true,
    dismissOnEscape: true,
    onDismiss: close,
  });

  // The kit's overlay wrapper is position:fixed with z-index auto, so the
  // app's sticky table header (z-index 5) paints over it. Raise the wrapper
  // to the kit's dropdown layer (--oc-z-dropdown: 1010); the class option
  // lands on the inner .oc-todo-popover, which the wrapper's fixed stacking
  // context already contains.
  (overlay.element as HTMLElement).style.zIndex = 'var(--oc-z-dropdown, 1010)';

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
