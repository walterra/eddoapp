/**
 * ordito add-todo form view.
 *
 * Component factory over `createForm`: scalar fields bind through
 * `@orditojs/ui-components`' `field()`, the tags array field renders as
 * chips with suggestions (`tag_entry.ts`), and submit runs the create
 * mutation with server field errors applied through `applyServerErrors`.
 * Ported from the React add_todo_popover_* components.
 *
 * Submit performs no optimistic cache insert: the server generates the
 * `_id`, so the created todo cannot be faked in cached ranges — the
 * changes bridge refreshes the lists instead.
 *
 * The form has no attachment upload or paste: POST attachments require an
 * existing `todoId`, which the add form only learns after creation. The
 * editor's description field owns attachment UI instead.
 */

import {
  computed,
  createForm,
  html,
  signal,
  type FormApi,
  type TemplateResult,
} from '@orditojs/core';
import { button, field } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import { CONTEXT_DEFAULT } from '../../../constants';
import { tagsResource } from '../../todo_resources';

import { tagsField, type TagEntryDeps } from './tag_entry';
import { createTodoMutation, TodoCreateError } from './todo_form_api';
import { parseTodoForm, todoFormSchema, type TodoFormValues } from './todo_form_schema';

/** Options wiring the form into its surrounding UI. */
export interface TodoFormViewOptions {
  /** Called with the created todo after a successful submit. */
  onSuccess?: (todo: Todo) => void;
  /** Called when the user cancels. */
  onCancel?: () => void;
  /** Submit button label. Defaults to 'Add'. */
  submitLabel?: string;
  /**
   * IANA timezone for the due-date default and the scheduled-time zone —
   * the ordito stand-in for the React `useUserTimeZone` context. The
   * caller (shell) supplies it from the user profile.
   */
  timeZone?: string;
  /**
   * Fixed parent todo (subtask creation): its context seeds the context
   * default, its id becomes the parentId, and the Parent ID field hides.
   */
  parentTodo?: { _id: string; context?: string };
  /**
   * Focus the title control on mount: `field()` forwards the `autofocus`
   * attribute and its `ref` callback focuses the rendered input (@orditojs/
   * ui-components 0.3.0). Off by default so plain embeds keep page focus.
   */
  autofocusTitle?: boolean;
}

/** Handles the component collects for tests and callers. */
export interface TodoFormHandles {
  /** The form instance behind the rendered fields. */
  form: FormApi<TodoFormValues>;
}

/** Structural collector shape (render() passes its HandleCollector). */
interface TodoFormHandleCollector {
  collect<K extends Extract<keyof TodoFormHandles, string>>(
    name: K,
    value: TodoFormHandles[K],
  ): void;
}

/**
 * Suggestion deps fed from the shared tags resource: tracked read for the
 * filter, lazy refresh when nothing is cached yet (ordito resources fetch
 * on demand — the React useTags query fired on mount).
 */
function createTagDeps(): TagEntryDeps {
  const tags = tagsResource();
  return {
    suggestions: () => tags().data ?? [],
    ensureSuggestions: () => {
      const state = tags.peek();
      if (state.data === undefined || state.status === 'errored') void tags.refresh();
    },
  };
}

/** Guard + submit flow: validate, mutate, apply server errors, reset on success. */
function createSubmitHandler(
  form: FormApi<TodoFormValues>,
  formError: (message: string | undefined) => void,
  options: TodoFormViewOptions,
): (event: Event) => Promise<void> {
  const mutation = createTodoMutation({
    timeZone: options.timeZone,
    parentTodo: options.parentTodo,
  });
  let submitting = false;
  return async (event: Event): Promise<void> => {
    event.preventDefault();
    if (submitting) return;
    if (!(await form.validateAll())) return;
    submitting = true;
    try {
      const created = await mutation.run(form.values());
      form.reset();
      formError(undefined);
      options.onSuccess?.(created);
    } catch (err) {
      reportFailure(err, form, formError);
    } finally {
      submitting = false;
    }
  };
}

/** Routes a submit failure to the server channel or the form-level banner. */
function reportFailure(
  err: unknown,
  form: FormApi<TodoFormValues>,
  formError: (message: string | undefined) => void,
): void {
  if (err instanceof TodoCreateError) {
    form.applyServerErrors(err.fieldErrors);
    formError(err.fieldErrors[''] ?? err.message);
    return;
  }
  formError(err instanceof Error ? err.message : 'Failed to create todo.');
}

/**
 * Title field, optionally self-focusing on mount.
 *
 * @param form the owning form
 * @param autofocus whether the control takes focus when the template mounts
 * @return the title field template
 */
function titleField(form: FormApi<TodoFormValues>, autofocus: boolean | undefined): TemplateResult {
  return autofocus
    ? field({
        form,
        name: 'title',
        label: 'Title',
        placeholder: 'What needs to be done?',
        control: { autofocus: true },
        ref: (el) => el?.focus(),
      })
    : field({ form, name: 'title', label: 'Title', placeholder: 'What needs to be done?' });
}

/** Link + Parent ID fields; the Parent ID input hides for a fixed parent. */
function linkAndParentFields(
  form: FormApi<TodoFormValues>,
  hasFixedParent: boolean,
): TemplateResult {
  const parentField = hasFixedParent
    ? ''
    : field({ form, name: 'parentId', label: 'Parent ID', placeholder: 'parent id (optional)' });
  return html`<div class="oc-todo-form__row">
    ${field({ form, name: 'link', label: 'Link', placeholder: 'url (optional)' })} ${parentField}
  </div>`;
}

/**
 * The add-todo form component factory.
 *
 * @param options success/cancel callbacks, submit label, timezone and parent
 * @return component: takes the render handle collector, returns the form template
 */
export function todoFormView(
  options: TodoFormViewOptions = {},
): (handles?: TodoFormHandleCollector) => TemplateResult {
  return (handles) => {
    const form = createForm(todoFormSchema, {
      url: '/api/todos',
      method: 'POST',
      parse: parseTodoForm,
    });
    const errorMessage = signal<string | undefined>(undefined);
    const banner = computed(() => errorMessage() ?? '');
    handles?.collect('form', form);

    return html`<form
      class="oc-todo-form"
      onsubmit=${createSubmitHandler(form, setFormError(errorMessage), options)}
    >
      ${titleField(form, options.autofocusTitle)}
      <div class="oc-todo-form__row">
        ${field({ form, name: 'context', label: 'Context', placeholder: CONTEXT_DEFAULT })}
        ${field({ form, name: 'due', label: 'Due date', placeholder: 'YYYY-MM-DD' })}
      </div>
      ${tagsField(form, createTagDeps())}
      ${field({ form, name: 'repeat', label: 'Repeat every (days)', placeholder: 'optional' })}
      ${linkAndParentFields(form, options.parentTodo !== undefined)}
      ${field({ form, name: 'description', label: 'Description', type: 'textarea' })}
      <p class="oc-todo-form__error" role="alert">${banner}</p>
      <div class="oc-todo-form__actions">
        ${button({ children: 'Cancel', onclick: () => options.onCancel?.() })}
        ${button({ children: options.submitLabel ?? 'Add', type: 'submit', variant: 'primary' })}
      </div>
    </form>`;
  };
}

/** Returns a writer for the form-level error signal. */
function setFormError(target: {
  set(message: string | undefined): void;
}): (message: string | undefined) => void {
  return (message) => target.set(message);
}
