/**
 * Attachments section for the ordito flyout.
 *
 * Lists the open todo's attachment documents and uploads/deletes through
 * the ordito-backed mutations in hooks/use_attachment.ts (compression,
 * hashed filenames and validation live there). State flows through the
 * flyout singleton's attachment signals.
 */

import { computed, html, signal, type TemplateResult } from '@orditojs/core';

import { flyout } from './flyout_state';

const LABEL_CLASS =
  'text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide';

/** Formats a byte count as a short human string. */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** One attachment row: filename, size, delete button; errors surface via onError. */
function attachmentRow(
  docId: string,
  filename: string,
  size: number,
  onError: (message: string) => void,
): TemplateResult {
  const remove = (): void => {
    flyout
      .removeAttachment(docId)
      .then((): void => undefined)
      .catch((err: unknown): void =>
        onError(err instanceof Error ? err.message : 'Failed to delete attachment.'),
      );
  };
  return html`<div class="flex items-center gap-2 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 dark:border-neutral-600 dark:bg-neutral-900/50"
    ><span class="min-w-0 flex-1 truncate text-sm">${filename}</span>
    <span class="text-xs text-neutral-500">${formatSize(size)}</span>
    <button
      type="button"
      aria-label="Delete attachment"
      class="oc-btn oc-btn--danger"
      onclick=${remove}
      >✕</button
    ></div>
  </div>`;
}

/** The attachments section: file picker, upload error line and doc list. */
export function attachmentsSection(): TemplateResult {
  const error = signal<string | undefined>(undefined);
  const rows = computed(() =>
    flyout
      .attachmentDocs()
      .map((doc) =>
        attachmentRow(doc._id, doc.filename, doc.size, (message: string): void =>
          error.set(message),
        ),
      ),
  );
  const upload = (file: File): void => {
    flyout
      .uploadAttachment(file)
      .then((): void => error.set(undefined))
      .catch((err: unknown): void =>
        error.set(err instanceof Error ? err.message : 'Failed to upload attachment.'),
      );
  };

  return html`<div data-testid="flyout-attachments"
    ><div class=${LABEL_CLASS}>Attachments</div>
    <div class="mt-2 space-y-1">${rows}</div>
    <p class="mt-2 text-sm text-red-600" role="alert"
      >${computed(() => error() ?? '')}</p
    >
    <label class="oc-btn mt-2 inline-block"
      >Upload<input
        type="file"
        aria-label="Attachment file"
        class="hidden"
        onchange=${(event: Event): void => {
          const input = event.target as HTMLInputElement;
          const file = input.files?.[0];
          input.value = '';
          if (file) upload(file);
        }}
      /></label
    ></div>
  </div>`;
}
