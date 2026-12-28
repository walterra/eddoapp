/**
 * ordito add-todo form view.
 *
 * Component factory over `createForm`: scalar fields bind through
 * `@orditojs/ui-components`' `field()`, the tags array field renders as
 * chips with an Enter-to-add entry input, and submit runs the create
 * mutation with server field errors applied through `applyServerErrors`.
 * Ported from the React add_todo_popover_* components; see PARITY.md for
 * the gaps (attachments, image paste, popover positioning, tag suggestions).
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

/** Scalar item of the tags array field (the core barrel omits the exported type). */
interface TagItemApi {
  readonly value: () => string | undefined;
}

/** The tags array field API, inferred from the form type. */
type TagsFieldApi = NonNullable<FormApi<TodoFormValues>['fields']['tags']>;

/** One tag chip: its value plus a remove button. */
function tagChip(item: TagItemApi, index: number, tags: TagsFieldApi): TemplateResult {
  const value = computed(() => item.value() ?? '');
  return html`<span class="oc-tag">
    ${value}
    ${button({
      children: '×',
      class: 'oc-tag__remove',
      onclick: () => tags.removeAt(index),
    })}
  </span>`;
}

/** Chips row for the tags field; re-renders on addItem/removeAt. */
function tagChips(tags: TagsFieldApi): TemplateResult {
  const chips = computed(() => tags.items().map((item, index) => tagChip(item, index, tags)));
  return html`<div class="oc-tag-row">${chips}</div>`;
}

/** Enter-to-add entry input for the tags field. */
function tagEntry(tags: TagsFieldApi): TemplateResult {
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const input = event.target as HTMLInputElement;
    const tag = input.value.trim();
    if (tag !== '') tags.addItem(tag);
    input.value = '';
  };
  return html`<input
    class="oc-field__input"
    aria-label="Add tag"
    placeholder="tags"
    onkeydown=${onKeydown}
  />`;
}

/** The tags field: label, chips, entry input and the array error channel. */
function tagsField(form: FormApi<TodoFormValues>): TemplateResult {
  const tags = form.fields.tags!;
  const errorText = computed(() => tags.error() ?? '');
  const invalid = computed(() => (tags.error() === undefined ? undefined : 'true'));
  return html`<div class="oc-field">
    <label class="oc-field__label">Tags</label>
    ${tagChips(tags)} ${tagEntry(tags)}
    <span class="oc-field__error" aria-invalid="${invalid}" role="alert">${errorText}</span>
  </div>`;
}

/** Guard + submit flow: validate, mutate, apply server errors, reset on success. */
function createSubmitHandler(
  form: FormApi<TodoFormValues>,
  formError: (message: string | undefined) => void,
  options: TodoFormViewOptions,
): (event: Event) => Promise<void> {
  let submitting = false;
  return async (event: Event): Promise<void> => {
    event.preventDefault();
    if (submitting) return;
    if (!(await form.validateAll())) return;
    submitting = true;
    try {
      const created = await createTodoMutation().run(form.values());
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
 * The add-todo form component factory.
 *
 * @param options success/cancel callbacks and the submit label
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
      ${field({ form, name: 'title', label: 'Title', placeholder: 'What needs to be done?' })}
      <div class="oc-todo-form__row">
        ${field({ form, name: 'context', label: 'Context', placeholder: CONTEXT_DEFAULT })}
        ${field({ form, name: 'due', label: 'Due date', placeholder: 'YYYY-MM-DD' })}
      </div>
      ${tagsField(form)}
      ${field({ form, name: 'repeat', label: 'Repeat every (days)', placeholder: 'optional' })}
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
