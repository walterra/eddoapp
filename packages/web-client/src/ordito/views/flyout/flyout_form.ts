/**
 * Edit-mode form for the ordito flyout.
 *
 * Port of the React flyout's EditFormFields (components/todo_flyout.tsx +
 * todo_edit_fields.tsx): createForm over the flyout schema, kit field()
 * controls, the tags chips field, the blocked-by editor, and a save path
 * through the audited save mutation (repeat handling and audit logging
 * included, mirroring useAuditedSaveTodoMutation). Server field errors
 * land in the form's ranked per-path channels.
 */

import {
  computed,
  createForm,
  html,
  signal,
  type FormApi,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { button, field } from '@orditojs/ui-components';

import { formatDateInTimeZone, getSystemTimeZone } from '@eddo/core-client';
import type { Todo, TodoNote } from '@eddo/core-shared';

import { auditedSaveTodoMutation } from '../../../hooks/use_audited_todo_mutations';

import { flyoutAuditRef } from './flyout_audit_log';
import { blockedByField, createBlockedByState } from './flyout_blocked_by';
import {
  assembleEditedTodo,
  flyoutFormSchema,
  parseFlyoutForm,
  type FlyoutFormValues,
} from './flyout_form_schema';
import { ensureFlyoutFormStyles } from './flyout_form_styles';
import { notesField } from './flyout_notes';
import { flyoutTagsField, tagSuggestionDeps, type TagsFieldApi } from './flyout_tags';

/** The flyout form instance type. */
export type FlyoutForm = FormApi<FlyoutFormValues>;

/** Deps wiring the form into its surrounding panel. */
export interface FlyoutFormOptions {
  /** IANA timezone for the "Set to today" default and scheduled-time zone. */
  timeZone?: string;
  /** Called with the saved todo after a successful save. */
  onSaved: (todo: Todo) => void;
  /** Returns to view mode through the unsaved-changes guard. */
  onCancel?: () => void;
}

/** Form handles the panel needs (dirty flag, reset, error display). */
export interface FlyoutFormHandles {
  readonly form: FlyoutForm;
  readonly dirty: () => boolean;
  readonly reset: (todo: Todo) => void;
}

/** Seeds every form field and the tags array from the loaded todo. */
function seedForm(form: FlyoutForm, todo: Todo): void {
  form.setValues({
    completed: todo.completed !== null,
    context: todo.context,
    description: todo.description,
    due: todo.due,
    externalId: todo.externalId ?? undefined,
    link: todo.link ?? undefined,
    parentId: todo.parentId ?? undefined,
    repeat: todo.repeat !== null ? String(todo.repeat) : undefined,
    scheduledTime: todo.scheduledTime ?? undefined,
    tags: todo.tags,
    title: todo.title,
  });
}

/**
 * Structural equality over form values (plain JSON-like payloads: strings,
 * booleans, undefined, arrays of strings, flat objects).
 */
function sameFormValues(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      left.every((item, index) => sameFormValues(item, right[index]))
    );
  }
  if (typeof left === 'object' && left !== null && typeof right === 'object' && right !== null) {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    return [...keys].every((key) =>
      sameFormValues(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
      ),
    );
  }
  return false;
}

/**
 * The "changed since open" predicate.
 *
 * The kit's version-stamped dirty flag marks seeded values dirty the moment
 * setValues seeds them (the version snapshot is taken at createForm and the
 * public API exposes no resnapshot), so a freshly opened edit form reports
 * dirty. Comparing live values against a deep clone of the seeded values
 * gives the unsaved-changes guard a predicate that is false until the user
 * actually edits something.
 */
function createBaselineDirty(form: FlyoutForm, notes: Signal<TodoNote[]>): () => boolean {
  const seeded = structuredClone(form.values());
  const seededNotes = structuredClone(notes.peek());
  return (): boolean =>
    !sameFormValues(form.values(), seeded) || !sameFormValues(notes(), seededNotes);
}

/** Inputs of the save handler factory. */
interface SaveHandlerInputs {
  readonly form: FlyoutForm;
  readonly blockedBy: () => string[];
  readonly options: FlyoutFormOptions;
  readonly todo: Todo;
  readonly notes: () => TodoNote[];
  readonly banner: (message: string | undefined) => void;
}

/** Guarded save flow: validate, mutate through the audited save. */
function createSaveHandler(inputs: SaveHandlerInputs): (event: Event) => Promise<void> {
  let saving = false;
  return async (event: Event): Promise<void> => {
    event.preventDefault();
    if (saving) return;
    if (!(await inputs.form.validateAll())) return;
    saving = true;
    try {
      const edited = assembleEditedTodo(
        inputs.todo,
        inputs.form.values() ?? {},
        inputs.options.timeZone,
      );
      const saved = await auditedSaveTodoMutation(flyoutAuditRef).run({
        originalTodo: inputs.todo,
        todo: { ...edited, blockedBy: inputs.blockedBy(), notes: inputs.notes() },
      });
      inputs.banner(undefined);
      inputs.options.onSaved(saved);
    } catch (err) {
      inputs.banner(err instanceof Error ? err.message : 'Failed to save todo.');
    } finally {
      saving = false;
    }
  };
}

/** Due-date field plus the "Set to today" button. */
function dueField(form: FlyoutForm, timeZone: string): TemplateResult {
  return html`<div class="flex items-end gap-2"
    >${field({ form, name: 'due', label: 'Due date', placeholder: 'YYYY-MM-DD' })}
    ${button({
      children: 'Set to today',
      onclick: (): void => {
        const due = form.fields.due?.value;
        due?.set(formatDateInTimeZone(new Date(), timeZone));
      },
    })}</div>
  </div>`;
}

/** Completed checkbox bound to the form's boolean field. */
function completedField(form: FlyoutForm): TemplateResult {
  // FieldApiFor distributes over boolean (true | false); widen the signal
  // back so the checkbox can write either value.
  const completed = form.fields.completed?.value as Signal<boolean | undefined> | undefined;
  return html`<label class="flex items-center gap-2 text-sm"
    ><input
      type="checkbox"
      aria-label="Completed"
      checked="${completed}"
      onchange=${(event: Event): void => completed?.set((event.target as HTMLInputElement).checked)}
    />Completed</label
  >`;
}

/** The scalar/text fields of the edit form. */
function scalarFields(form: FlyoutForm, timeZone: string): TemplateResult {
  return html`${field({ form, name: 'title', label: 'Todo', placeholder: 'todo' })}
  ${field({ form, name: 'context', label: 'Context', placeholder: 'context' })}
  ${dueField(form, timeZone)}
  ${field({
    form,
    name: 'scheduledTime',
    label: 'Scheduled time',
    placeholder: 'HH:mm',
  })}
  ${field({ form, name: 'description', label: 'Description', type: 'textarea' })}
  ${field({
    form,
    name: 'repeat',
    label: 'Repeat in X days',
    placeholder: 'days',
    ref: (element) => element?.setAttribute('aria-label', 'Repeat'),
  })}
  ${field({ form, name: 'link', label: 'Link', placeholder: 'url' })}
  ${field({
    form,
    name: 'externalId',
    label: 'External ID',
    placeholder: 'github:owner/repo/issues/123',
  })}
  ${field({ form, name: 'parentId', label: 'Parent ID', placeholder: 'parent id (optional)' })}
  ${completedField(form)}`;
}

/** Builder result: the form template, the form instance, and the dirty predicate. */
export interface FlyoutEditor {
  readonly template: TemplateResult;
  readonly form: FlyoutForm;
  /** True once a value differs from the seeded baseline (false on open). */
  readonly isDirty: () => boolean;
}

/** Builds the edit form for one todo; the caller owns the mount lifecycle. */
export function createFlyoutEditor(todo: Todo, options: FlyoutFormOptions): FlyoutEditor {
  ensureFlyoutFormStyles();
  const form = createForm(flyoutFormSchema, {
    method: 'PUT',
    parse: parseFlyoutForm,
    url: `/api/todos/${encodeURIComponent(todo._id)}`,
  });
  const bannerError = signal<string | undefined>(undefined);
  const blockedBy = createBlockedByState(todo.blockedBy ?? []);
  const notes = signal<TodoNote[]>([...(todo.notes ?? [])]);
  seedForm(form, todo);
  const isDirty = createBaselineDirty(form, notes);
  const save = createSaveHandler({
    blockedBy: () => blockedBy.blockedBy(),
    banner: (message) => bannerError.set(message),
    form,
    notes: () => notes(),
    options,
    todo,
  });
  const cancel =
    options.onCancel === undefined
      ? []
      : [button({ children: 'Cancel', onclick: () => options.onCancel?.() })];

  const template = html`<form
    class="oc-flyout-form flex flex-col gap-4"
    data-testid="flyout-edit-form"
    onsubmit=${save}
  >
    ${scalarFields(form, options.timeZone ?? getSystemTimeZone())}
    ${flyoutTagsField(form.fields.tags as TagsFieldApi, tagSuggestionDeps())}
    ${blockedByField(blockedBy, () => [todo._id, ...blockedBy.blockedBy()])} ${notesField(notes)}
    <p class="text-sm text-red-600" role="alert">${computed(() => bannerError() ?? '')}</p>
    <div class="flex justify-end gap-2">
      ${cancel} ${button({ children: 'Save', type: 'submit', variant: 'primary' })}
    </div>
  </form>`;
  return { form, isDirty, template };
}
