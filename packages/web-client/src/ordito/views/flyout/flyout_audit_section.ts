/**
 * Audit section for the ordito flyout.
 *
 * Resolves the open todo's auditLog entry ids through the keyed
 * audit by-ids resource (ordito/audit_resources.ts) and renders the
 * entries newest-first. Stream-received entries in the audit stream
 * store take precedence when present.
 */

import { computed, html, type TemplateResult } from '@orditojs/core';

import type { AuditLogAlpha1, Todo } from '@eddo/core-shared';

import { aggregateEntries } from '../../../hooks/use_audit_log_stream';
import { auditByIdsResource } from '../../audit_resources';
import { peekAuditBuckets } from '../../audit_stream_store';

const LABEL_CLASS =
  'text-xs font-medium text-neutral-500 dark:text-neutral-400 uppercase tracking-wide';

/** Resolves entries by id: stream store first, then the by-ids resource. */
function resolveEntries(auditIds: readonly string[]): AuditLogAlpha1[] {
  if (auditIds.length === 0) return [];
  const fromStream = aggregateEntries(peekAuditBuckets()).filter((entry) =>
    auditIds.includes(entry._id),
  );
  if (fromStream.length === auditIds.length) return fromStream;
  const fetched = auditByIdsResource(auditIds)().data ?? [];
  const byId = new Map(fetched.map((entry) => [entry._id, entry]));
  for (const entry of fromStream) byId.set(entry._id, entry);
  return [...byId.values()].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
}

/** One entry row: action label, relative time, message. */
function entryRow(entry: AuditLogAlpha1): TemplateResult {
  return html`<div class="flex items-baseline gap-2 text-xs text-neutral-500"
    ><span class="font-mono">${entry.action}</span>
    <span>${new Date(entry.timestamp).toLocaleString()}</span>
    <span class="truncate">${entry.message ?? ''}</span></div>
  </div>`;
}

/** The audit history section; renders nothing for todos without entries. */
export function auditSection(todo: Todo): TemplateResult {
  const auditIds = computed(() => todo.auditLog ?? []);
  const rows = computed(() => resolveEntries(auditIds()).map(entryRow));
  const empty = computed(() => (auditIds().length === 0 ? 'true' : undefined));
  return html`<div data-testid="flyout-audit" hidden="${empty}"
    ><div class=${LABEL_CLASS}>Audit (${auditIds().length})</div>
    <div class="mt-2 space-y-1">${rows}</div></div>
  </div>`;
}
