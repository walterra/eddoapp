/**
 * Notes section for the ordito flyout.
 *
 * Renders the todo's work-diary notes chronologically and adds new notes
 * through the audited update mutation (audit action 'update'). React
 * parity is partial: React's NotesField also edits and deletes individual
 * notes (with attachments); this section only appends notes.
 */

import { computed, html, signal, type TemplateResult } from '@orditojs/core';

import type { Todo, TodoNote } from '@eddo/core-shared';

import { auditedUpdateTodoMutation } from '../../../hooks/use_audited_todo_mutations';

import { flyoutAuditRef } from './flyout_audit_log';

const LABEL_CLASS =
  'text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide';

/** Builds one new note entry from its content. */
export function createNote(content: string): TodoNote {
  const now = new Date().toISOString();
  return { content, createdAt: now, id: crypto.randomUUID() };
}

/** Saves the todo with one appended note; keeps the flyout open on error. */
async function addNote(todo: Todo, content: string): Promise<void> {
  const mutation = auditedUpdateTodoMutation(flyoutAuditRef);
  const updated: Todo = { ...todo, notes: [...(todo.notes ?? []), createNote(content)] };
  try {
    await mutation.run({ originalTodo: todo, todo: updated });
  } catch (err) {
    console.error('Failed to add note:', err);
  }
}

/** One note row: timestamp + content. */
function noteRow(note: TodoNote): TemplateResult {
  return html`<div class="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 dark:border-neutral-600 dark:bg-neutral-900/50"
    ><div class="text-xs text-neutral-500">${new Date(note.createdAt).toLocaleString()}</div>
    <div class="whitespace-pre-wrap text-sm">${note.content}</div></div>
  </div>`;
}

/** The notes section: sorted list plus an add-note entry. */
export function notesSection(todo: Todo): TemplateResult {
  const entry = signal<string>('');
  const rows = computed(() =>
    [...(todo.notes ?? [])]
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .map(noteRow),
  );
  const count = computed(() => `Notes (${todo.notes?.length ?? 0})`);
  const empty = computed(() =>
    todo.notes === undefined || todo.notes.length === 0 ? 'true' : undefined,
  );

  return html`<div data-testid="flyout-notes"
    ><div class=${LABEL_CLASS}>${count}</div>
    <div class="mt-2 space-y-2" hidden="${empty}">${rows}</div>
    <textarea
      class="oc-field__input mt-2"
      aria-label="New note"
      placeholder="Add a note..."
      rows="2"
      value="${entry}"
      oninput=${(event: Event): void => entry.set((event.target as HTMLTextAreaElement).value)}
    ></textarea>
    <button
      type="button"
      class="oc-btn oc-btn--primary mt-1"
      onclick=${(): void => {
        const content = entry().trim();
        if (content === '') return;
        entry.set('');
        void addNote(todo, content);
      }}
      >Add note</button
    ></div>
  </div>`;
}
