/**
 * Notes for the ordito flyout.
 *
 * Edit mode keeps notes in a signal owned by the surrounding form so Add,
 * Cancel, dirty tracking and Save behave like React's NotesField. View mode
 * renders the same notes read-only and hides the section when empty.
 */

import { computed, html, signal, type Signal, type TemplateResult } from '@orditojs/core';

import type { Todo, TodoNote } from '@eddo/core-shared';

const LABEL_CLASS =
  'text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide';

/** Builds one new note entry from its content. */
export function createNote(content: string): TodoNote {
  const now = new Date().toISOString();
  return { content, createdAt: now, id: crypto.randomUUID() };
}

/** One read-only note row, oldest first. */
function noteRow(note: TodoNote): TemplateResult {
  return html`<div class="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 dark:border-neutral-600 dark:bg-neutral-900/50"
    ><div class="text-xs text-neutral-500">${new Date(note.createdAt).toLocaleString()}</div>
    <div class="whitespace-pre-wrap text-sm">${note.content}</div></div>
  </div>`;
}

/** Sorted read-only note rows. */
function noteRows(notes: readonly TodoNote[]): TemplateResult[] {
  return [...notes]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .map(noteRow);
}

/**
 * Read-only notes section for view mode.
 *
 * @param todo todo whose notes are displayed
 * @return notes markup, or an empty string when there are no notes
 */
export function notesView(todo: Todo): TemplateResult | string {
  const notes = todo.notes ?? [];
  if (notes.length === 0) return '';
  return html`<div data-testid="flyout-notes-view">
    <div class=${LABEL_CLASS}>Notes (${notes.length})</div>
    <div class="mt-2 space-y-2">${noteRows(notes)}</div>
  </div>`;
}

interface NoteComposerDeps {
  readonly adding: Signal<boolean>;
  readonly entry: Signal<string>;
  readonly notes: Signal<TodoNote[]>;
}

/** Add-note composer with React's placeholder, Cancel and disabled Add Note. */
function noteComposer(deps: NoteComposerDeps): TemplateResult {
  const { adding, entry, notes } = deps;
  const add = (): void => {
    const content = entry().trim();
    if (content === '') return;
    notes.set([...notes(), createNote(content)]);
    entry.set('');
    adding.set(false);
  };
  const cancel = (): void => {
    entry.set('');
    adding.set(false);
  };
  return html`<div
    class="mb-3 space-y-2 rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-900/30"
  >
    <textarea
      class="oc-field__input"
      placeholder="Add a note... (supports Markdown)"
      rows="3"
      value=${entry}
      oninput=${(event: Event): void => entry.set((event.target as HTMLTextAreaElement).value)}
    ></textarea>
    <div class="flex justify-end gap-2">
      <button type="button" class="oc-btn" onclick=${cancel}>Cancel</button>
      <button
        type="button"
        class="oc-btn oc-btn--primary"
        disabled=${computed(() => (entry().trim() === '' ? '' : undefined))}
        aria-disabled=${computed(() => (entry().trim() === '' ? 'true' : undefined))}
        onclick=${add}
      >
        Add Note
      </button>
    </div>
  </div>`;
}

/**
 * Edit-mode notes field.
 *
 * @param notes live notes array owned by the flyout editor
 * @return notes header, composer and chronological note list
 */
export function notesField(notes: Signal<TodoNote[]>): TemplateResult {
  const adding = signal(false);
  const entry = signal('');
  const count = computed(() => (notes().length > 0 ? `Notes (${notes().length})` : 'Notes'));
  const addButton = computed<readonly TemplateResult[]>(() =>
    adding()
      ? []
      : [
          html`<button type="button" class="oc-btn" onclick=${() => adding.set(true)}>
            Add Note
          </button>`,
        ],
  );
  const composer = computed<readonly TemplateResult[]>(() =>
    adding() ? [noteComposer({ adding, entry, notes })] : [],
  );
  const empty = computed<readonly TemplateResult[]>(() =>
    notes().length === 0 && !adding()
      ? [
          html`<p class="text-sm text-neutral-500 dark:text-neutral-400">
            No notes yet. Add notes to track progress and decisions.
          </p>`,
        ]
      : [],
  );
  const rows = computed(() => noteRows(notes()));
  return html`<div data-testid="flyout-notes">
    <div class="mb-2 flex items-center justify-between">
      <div class=${LABEL_CLASS}>${count}</div>
      ${addButton}
    </div>
    ${composer}
    <div class="mt-2 space-y-2">${rows}</div>
    ${empty}
  </div>`;
}
