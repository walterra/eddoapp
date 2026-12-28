/**
 * The ordito audit sidebar ("Activity"): collapsible entry list fed by the
 * shared audit stream store, with source filters and flyout opening.
 *
 * Port of components/audit_sidebar.tsx. The host mounts it into a slot
 * element inside its layout (todos_view.tsx); expansion state lives in
 * ordito/views/audit/audit_sidebar_state.ts so host controls (header
 * button) and the sidebar's own collapse button share one source.
 *
 * While expanded: fetches the initial by-source buckets once and connects
 * the audit SSE stream; entries arrive through the store and render from
 * the buckets signal. Entry clicks open the todo in the flyout. The React
 * hover-highlight bridge is intentionally not ported (the ordito graph
 * does not consume the highlight context yet).
 */

import {
  computed,
  effect,
  html,
  mount as mountTemplate,
  type TemplateResult,
} from '@orditojs/core';

import type { AuditLogAlpha1 } from '@eddo/core-shared';

import { auditBySourceResource, type AuditLogBySourceResponse } from '../../audit_resources';
import {
  auditBucketsSignal,
  mergeInitialAuditBuckets,
  type AuditEntriesBySource,
} from '../../audit_stream_store';
import { authState } from '../auth/auth_state';
import { flyout } from '../flyout/flyout_state';
import {
  filterEntriesBySource,
  formatRelativeTime,
  getDeletedEntityIds,
  getEntryTitle,
} from './audit_sidebar_helpers';
import { auditSidebar, type AuditSourceFilter } from './audit_sidebar_state';
import { createAuditStreamClient, type AuditStreamClient } from './audit_stream_client';

/** Entries displayed at most. */
const MAX_DISPLAY_ENTRIES = 20;
/** Initial fetch cap per source bucket. */
const LIMIT_PER_SOURCE = 20;

/** Source filter buttons in display order. */
const SOURCE_FILTERS: readonly { readonly source: AuditSourceFilter; readonly label: string }[] = [
  { source: 'all', label: 'All' },
  { source: 'web', label: 'Web' },
  { source: 'mcp', label: 'MCP' },
  { source: 'github-sync', label: 'GitHub' },
  { source: 'rss-sync', label: 'RSS' },
  { source: 'email-sync', label: 'Email' },
] as const;

/** One entry row: title, optional message, action · source · time. */
function entryRow(entry: AuditLogAlpha1, deletedIds: Set<string>): TemplateResult {
  const clickable = !deletedIds.has(entry.entityId);
  return html`<button
    type="button"
    class=${computed(
      () =>
        `w-full border-b border-neutral-200 px-3 py-2 text-left dark:border-neutral-700 ${
          clickable
            ? 'cursor-pointer hover:bg-neutral-100 dark:hover:bg-neutral-700'
            : 'cursor-default opacity-60'
        }`,
    )}
    disabled=${computed(() => (clickable ? undefined : 'true'))}
    onclick=${(): void => {
      if (clickable) flyout.openTodoById(entry.entityId);
    }}
    ><p class="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100"
      >${getEntryTitle(entry)}</p
    >${
      entry.message
        ? html`<p class="truncate text-xs text-neutral-600 italic dark:text-neutral-300">
            ${entry.message}
          </p>`
        : ''
    }
    <p class="flex items-center gap-1 text-xs text-neutral-500 dark:text-neutral-400"
      >${entry.action} · ${entry.source} · ${formatRelativeTime(entry.timestamp)}</p
    ></button>
  </button>`;
}

/** The sidebar header: title, connection dot, collapse button. */
function sidebarHeader(): TemplateResult {
  return html`<header
    class="flex items-center justify-between border-b border-neutral-200 px-3 py-2 dark:border-neutral-700"
  >
    <div class="flex items-center gap-2">
      <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Activity</h2>
      <span
        class=${computed(
          () => `h-2 w-2 rounded-full ${authStreamConnected() ? 'bg-green-500' : 'bg-neutral-400'}`,
        )}
        title=${computed(() => (authStreamConnected() ? 'Connected' : 'Disconnected'))}
      ></span>
    </div>
    <button
      type="button"
      class="p-1 text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200"
      data-testid="audit-collapse"
      title="Collapse sidebar"
      onclick=${(): void => auditSidebar.setExpanded(false)}
    >
      ✕
    </button>
  </header>`;
}

/** One source filter chip. */
function sourceFilterChip(source: AuditSourceFilter, label: string): TemplateResult {
  return html`<button
    type="button"
    class=${computed(
      () =>
        `rounded px-2 py-0.5 text-xs ${
          auditSidebar.sourceFilter() === source
            ? 'bg-primary-100 text-primary-700 dark:bg-primary-900 dark:text-primary-300'
            : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-700'
        }`,
    )}
    data-testid=${`audit-filter-${source}`}
    onclick=${(): void => auditSidebar.setSourceFilter(source)}
  >
    ${label}
  </button>`;
}

/** The source filter button row. */
function sourceFilterBar(): TemplateResult {
  return html`<div
    class="flex flex-wrap gap-1 border-b border-neutral-200 px-3 py-2 dark:border-neutral-700"
    >${SOURCE_FILTERS.map(({ source, label }) => sourceFilterChip(source, label))}</div>
  </div>`;
}

/** The expanded sidebar template. */
function sidebarTemplate(
  entries: () => AuditLogAlpha1[],
  deletedIds: () => Set<string>,
): TemplateResult {
  return html`<aside
    class="sticky top-0 flex h-screen flex-col border-l border-neutral-200 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800"
    data-testid="audit-sidebar"
    style="width: 320px; min-width: 320px"
  >
    ${sidebarHeader()} ${sourceFilterBar()}
    <div class="flex-1 overflow-y-auto" data-testid="audit-entries">
      ${computed<readonly TemplateResult[]>(() => {
        const list = entries();
        if (list.length === 0) {
          const message =
            auditSidebar.sourceFilter() === 'all'
              ? 'No activity yet'
              : `No ${auditSidebar.sourceFilter()} activity`;
          return [html`<div class="p-3 text-center text-sm text-neutral-500">${message}</div>`];
        }
        return list.map((entry) => entryRow(entry, deletedIds()));
      })}
    </div>
    <div
      class="border-t border-neutral-200 px-3 py-2 text-center text-xs text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
      data-testid="audit-footer"
      hidden=${computed(() =>
        Math.min(entries().length, MAX_DISPLAY_ENTRIES) > 0 ? undefined : 'true',
      )}
    >
      Showing last ${computed(() => Math.min(entries().length, MAX_DISPLAY_ENTRIES))} activities
    </div>
  </aside>`;
}

/** The collapsed edge toggle (fixed to the right edge). */
function collapsedToggle(): TemplateResult {
  return html`<button
    type="button"
    class="fixed top-1/2 right-0 z-10 -translate-y-1/2 rounded-l-md border border-r-0 border-neutral-200 bg-white px-1 py-3 text-neutral-600 shadow-sm hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
    data-testid="audit-collapsed-toggle"
    title="Show activity log"
    onclick=${(): void => auditSidebar.setExpanded(true)}
  >
    📋
  </button>`;
}

// Replaced by the mount when a stream client is running.
let authStreamConnected: () => boolean = (): boolean => false;

/** Stream client lifecycle shared by the mount effect. */
interface StreamLifecycle {
  client: AuditStreamClient | undefined;
  initialFetched: boolean;
}

/** Starts the SSE stream and the one-time initial fetch, merging buckets. */
function syncStreamData(lifecycle: StreamLifecycle): void {
  const token = authState.token.peek()?.token;
  if (lifecycle.client === undefined && token !== undefined) {
    lifecycle.client = createAuditStreamClient({
      token,
      maxEntriesPerSource: LIMIT_PER_SOURCE,
    });
    authStreamConnected = (): boolean => lifecycle.client?.connected.peek() ?? false;
  }
  const resource = auditBySourceResource(LIMIT_PER_SOURCE);
  if (!lifecycle.initialFetched) {
    lifecycle.initialFetched = true;
    void resource.refresh();
  }
  const data = resource().data;
  if (data !== undefined) mergeInitialAuditBuckets(entriesOf(data), LIMIT_PER_SOURCE);
}

/** Stops the stream and resets the connection indicator. */
function stopStream(lifecycle: StreamLifecycle): void {
  lifecycle.client?.stop();
  lifecycle.client = undefined;
  authStreamConnected = (): boolean => false;
}

/** The filtered entries list read from the shared buckets signal. */
function entriesList(): AuditLogAlpha1[] {
  return filterEntriesBySource(
    auditEntriesBySourceTracked(),
    auditSidebar.sourceFilter(),
    MAX_DISPLAY_ENTRIES,
  );
}

/**
 * Mounts the audit sidebar into a slot element; returns the teardown.
 *
 * @param slot the host layout element the sidebar renders into
 * @return the full teardown
 */
export function mountAuditSidebar(slot: HTMLElement): () => void {
  const lifecycle: StreamLifecycle = { client: undefined, initialFetched: false };
  const entries = computed<AuditLogAlpha1[]>(entriesList);

  const effectRef = effect((): void => {
    if (!auditSidebar.expanded()) {
      stopStream(lifecycle);
      return;
    }
    syncStreamData(lifecycle);
  });

  let mountResult: (() => void) | undefined;

  const renderBody = (): void => {
    mountResult?.();
    slot.textContent = '';
    const template = auditSidebar.expanded()
      ? sidebarTemplate(entries, deletedIdsOf(entries))
      : collapsedToggle();
    mountResult = mountTemplate(template, slot);
  };

  const renderEffect = effect(renderBody);

  return (): void => {
    renderEffect.dispose();
    effectRef.dispose();
    stopStream(lifecycle);
    mountResult?.();
    slot.textContent = '';
  };
}

/** Reads the shared buckets signal (tracked). */
function auditEntriesBySourceTracked(): AuditEntriesBySource {
  return auditBucketsSignal()();
}

/** Buckets of a by-source response. */
function entriesOf(data: AuditLogBySourceResponse): AuditEntriesBySource {
  return data.entriesBySource;
}

/** Deleted-entity ids derived from the current entries. */
function deletedIdsOf(entries: () => AuditLogAlpha1[]): () => Set<string> {
  return computed(() => getDeletedEntityIds(entries()));
}
