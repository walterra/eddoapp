/**
 * ordito add-todo form view.
 *
 * Component factory over `createForm`: scalar fields bind through
 * `@orditojs/ui-components`' `field()`, the tags array field renders as
 * chips with suggestions (`tag_entry.ts`), and submit runs the create
 * mutation with server field errors applied through `applyServerErrors`.
 * Ported from the React add_todo_popover_* components: the compact
 * reference layout (header with a "More options" expander, title, context
 * + due row, tags) with the description/repeat/link/parent fields behind
 * the expander, and context/due pre-filled with their defaults like the
 * React initial state.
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
  type Computed,
  type FormApi,
  type TemplateResult,
} from '@orditojs/core';
import { button, field } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import { CONTEXT_DEFAULT } from '../../../constants';
import { tagsResource } from '../../todo_resources';

import { tagsField, type TagEntryDeps } from './tag_entry';
import { createTodoMutation, TodoCreateError } from './todo_form_api';
import {
  defaultDueDate,
  parseTodoForm,
  todoFormSchema,
  type TodoFormValues,
} from './todo_form_schema';
import { ensureTodoFormStyles } from './todo_form_styles';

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
    if (!(await form.validateAll())) {
      formError('Failed to complete operation. Please try again.');
      return;
    }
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

/** Fields behind the "More options" expander, in the reference order. */
function advancedFields(form: FormApi<TodoFormValues>, hasFixedParent: boolean): TemplateResult {
  return html`<div class="oc-todo-form__advanced">
    ${field({ form, name: 'description', label: 'Description', type: 'textarea' })}
    ${field({ form, name: 'repeat', label: 'Repeat every (days)', placeholder: 'optional' })}
    ${linkAndParentFields(form, hasFixedParent)}
  </div>`;
}

/** Header row: "Add Todo" title plus the More options / Hide options toggle. */
function formHeader(onToggle: () => void, expanded: Computed<boolean>): TemplateResult {
  const label = computed(() => (expanded() ? 'Hide options' : 'More options'));
  // Attribute slots drop falsy values, so aria-expanded maps to strings.
  const expandedAttr = computed(() => (expanded() ? 'true' : 'false'));
  return html`<div class="oc-todo-form__header">
    <span>Add Todo</span>
    <button
      type="button"
      class="oc-todo-form__toggle"
      aria-expanded="${expandedAttr}"
      onclick=${onToggle}
    >
      ${label}
    </button>
  </div>`;
}

/** Cancel and submit controls; Add stays disabled until a title is present. */
function submitControls(
  form: FormApi<TodoFormValues>,
  options: TodoFormViewOptions,
): TemplateResult {
  const titleMissing = computed(() => {
    const title = form.values().title;
    return typeof title !== 'string' || title.trim() === '';
  });
  return html`<div class="oc-todo-form__actions">
    ${button({ children: 'Cancel', onclick: () => options.onCancel?.() })}
    <button
      type="submit"
      class="oc-btn oc-btn--primary"
      disabled=${computed(() => (titleMissing() ? '' : undefined))}
      aria-disabled=${computed(() => (titleMissing() ? 'true' : undefined))}
    >
      ${options.submitLabel ?? 'Add'}
    </button>
  </div>`;
}

/**
 * Pre-fills context and due with their defaults, mirroring the React form's
 * initial state (`createInitialState` seeds context and today's date).
 */
function seedDefaults(form: FormApi<TodoFormValues>, options: TodoFormViewOptions): void {
  // The form's mapped field entries type as possibly-undefined even for
  // declared keys; the schema always declares context and due.
  form.fields.context?.value.set(options.parentTodo?.context ?? CONTEXT_DEFAULT);
  form.fields.due?.value.set(defaultDueDate(options.timeZone));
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
    ensureTodoFormStyles();
    const form = createForm(todoFormSchema, {
      url: '/api/todos',
      method: 'POST',
      parse: parseTodoForm,
    });
    seedDefaults(form, options);
    const errorMessage = signal<string | undefined>(undefined);
    const banner = computed(() => errorMessage() ?? '');
    const advanced = signal(false);
    const hasFixedParent = options.parentTodo !== undefined;
    // A reactive text slot stringifies a single TemplateResult, so the
    // conditional section travels as a template LIST (the array binding
    // rebuilds the section on toggle).
    const advancedSection = computed(() =>
      advanced() ? [advancedFields(form, hasFixedParent)] : [],
    );
    handles?.collect('form', form);

    return html`<form
      class="oc-todo-form"
      data-testid="todo-form"
      onsubmit=${createSubmitHandler(form, setFormError(errorMessage), options)}
    >
      ${formHeader(() => advanced.update((value) => !value), advanced)}
      ${titleField(form, options.autofocusTitle)}
      <div class="oc-todo-form__row">
        ${field({
          form,
          name: 'context',
          label: 'Context',
          placeholder: CONTEXT_DEFAULT,
          class: 'oc-todo-form__context',
        })}
        ${field({
          form,
          name: 'due',
          label: 'Due date',
          placeholder: 'YYYY-MM-DD',
          class: 'oc-todo-form__due',
        })}
      </div>
      ${tagsField(form, createTagDeps())} ${advancedSection}
      <p class="oc-todo-form__error" role="alert">${banner}</p>
      ${submitControls(form, options)}
    </form>`;
  };
}

/** Returns a writer for the form-level error signal. */
function setFormError(target: {
  set(message: string | undefined): void;
}): (message: string | undefined) => void {
  return (message) => target.set(message);
}
