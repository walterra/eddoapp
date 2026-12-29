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
 *
 * Colors resolve through the shared `--ob-*` palette variables (see
 * views/ob_styles.ts) that flip with the app's `.dark` class, so the
 * sidebar follows dark mode like every other ported view.
 */

import {
  computed,
  effect,
  html,
  mount as mountTemplate,
  signal,
  type Effect,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';

import type { AuditLogAlpha1, AuditSource } from '@eddo/core-shared';

import { auditBySourceResource, type AuditLogBySourceResponse } from '../../audit_resources';
import {
  auditBucketsSignal,
  mergeInitialAuditBuckets,
  type AuditEntriesBySource,
} from '../../audit_stream_store';
import { iconTemplate } from '../app_shell/icons';
import { authState } from '../auth/auth_state';
import { flyout } from '../flyout/flyout_state';
import {
  actionConfig,
  filterEntriesBySource,
  formatRelativeTime,
  getDeletedEntityIds,
  getEntryTitle,
  SOURCE_ICON_PATHS,
} from './audit_sidebar_helpers';
import { auditSidebar, type AuditSourceFilter } from './audit_sidebar_state';
import { createAuditStreamClient, type AuditStreamClient } from './audit_stream_client';

/** Entries displayed at most. */
const MAX_DISPLAY_ENTRIES = 20;
/** Initial fetch cap per source bucket. */
const LIMIT_PER_SOURCE = 20;

/** Id of the injected sidebar <style> element; the idempotency key. */
const AUDIT_STYLE_ID = 'ordito-audit-styles';

/**
 * Sidebar surface rules keyed by element id, in the ob_styles.ts pattern.
 * Colors use the shared `--ob-*` palette variables, which flip with the
 * app's `.dark` class, so dark mode applies without tailwind `dark:`
 * variants.
 */
const AUDIT_STYLE = `
.ob-audit { display: flex; width: 320px; min-width: 320px; flex-direction: column; position: sticky; top: 0; height: 100vh; border-left: 1px solid var(--ob-border); background: var(--ob-surface); }
.ob-audit button:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }
.ob-audit__header { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--ob-border); padding: 8px 12px; }
.ob-audit__heading { display: flex; align-items: center; gap: 8px; }
.ob-audit__title { margin: 0; font-size: 0.875rem; font-weight: 600; color: var(--ob-text); }
.ob-audit__dot { width: 8px; height: 8px; border-radius: 9999px; background: var(--ob-text-muted); }
.ob-audit__dot--live { background: #22c55e; }
.ob-audit__collapse { display: inline-flex; border: none; background: transparent; padding: 4px; color: var(--ob-text-muted); cursor: pointer; }
.ob-audit__collapse:hover { color: var(--ob-text); }
.ob-audit__filters { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--ob-border); padding: 8px 12px; }
.ob-audit__filter { border: none; border-radius: 4px; background: var(--ob-surface-hover); padding: 2px 8px; font-size: 0.75rem; color: var(--ob-text-muted); cursor: pointer; transition: background-color 200ms, color 200ms; }
.ob-audit__filter:hover { background: var(--ob-border); color: var(--ob-text); }
.ob-audit__filter--active { background: var(--ob-active-bg); color: var(--ob-active-fg); font-weight: 500; }
.ob-audit__entries { flex: 1; overflow-y: auto; }
.ob-audit__entry { display: block; width: 100%; border: none; border-bottom: 1px solid var(--ob-border); background: transparent; padding: 8px 12px; text-align: left; cursor: pointer; transition: background-color 100ms; }
.ob-audit__entry:hover { background: var(--ob-surface-hover); }
.ob-audit__entry--disabled { cursor: default; opacity: 0.6; }
.ob-audit__entry--disabled:hover { background: transparent; }
.ob-audit__entry-title { margin: 0; overflow: hidden; font-size: 0.875rem; font-weight: 500; color: var(--ob-text); text-overflow: ellipsis; white-space: nowrap; }
.ob-audit__entry-message { margin: 0; overflow: hidden; font-size: 0.75rem; font-style: italic; color: var(--ob-text-muted); text-overflow: ellipsis; white-space: nowrap; }
.ob-audit__entry-meta { display: flex; align-items: center; gap: 4px; margin: 0; font-size: 0.75rem; color: var(--ob-text-muted); }
.ob-audit__entry-action-icon { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.ob-audit__entry-source-icon { display: inline-flex; align-items: center; }
.ob-audit__empty { padding: 12px; text-align: center; font-size: 0.875rem; color: var(--ob-text-muted); }
.ob-audit__footer { border-top: 1px solid var(--ob-border); padding: 8px 12px; text-align: center; font-size: 0.75rem; color: var(--ob-text-muted); }
.ob-audit__collapsed { position: fixed; top: 50%; right: 0; z-index: 10; display: inline-flex; transform: translateY(-50%); border: 1px solid var(--ob-border); border-right: none; border-radius: 6px 0 0 6px; background: var(--ob-surface); color: var(--ob-text-muted); padding: 12px 4px; box-shadow: 0 1px 2px rgb(0 0 0 / 0.05); cursor: pointer; }
.ob-audit__collapsed:hover { background: var(--ob-surface-hover); color: var(--ob-text); }
`;

/**
 * Injects the sidebar stylesheet into <head> once; a no-op while the
 * style tag is present.
 */
export function ensureAuditStyles(): void {
  if (document.getElementById(AUDIT_STYLE_ID) !== null) return;
  const style = document.createElement('style');
  style.id = AUDIT_STYLE_ID;
  style.textContent = AUDIT_STYLE;
  document.head.append(style);
}

/** Source filter buttons in display order. */
const SOURCE_FILTERS: readonly { readonly source: AuditSourceFilter; readonly label: string }[] = [
  { source: 'all', label: 'All' },
  { source: 'web', label: 'Web' },
  { source: 'mcp', label: 'MCP' },
  { source: 'github-sync', label: 'GitHub' },
  { source: 'rss-sync', label: 'RSS' },
  { source: 'email-sync', label: 'Email' },
] as const;

/** Builds the source icon (Bi path data) as a template-parsed fragment. */
function sourceIcon(source: AuditSource): TemplateResult {
  const path = SOURCE_ICON_PATHS[source];
  const template = document.createElement('template');
  template.innerHTML =
    `<svg viewBox="0 0 24 24" aria-hidden="true" class="ob-audit__entry-source-icon" ` +
    `fill="currentColor" height="0.9em" width="0.9em" xmlns="http://www.w3.org/2000/svg">` +
    `<path d="${path}"></path></svg>`;
  const first = template.content.firstElementChild;
  if (first === null) throw new Error(`audit: source icon "${source}" failed to parse`);
  const fragment = document.createDocumentFragment();
  fragment.append(first);
  return { fragment, dispose: (): void => undefined };
}

/** One entry row: title, optional message, action icon · source icon · time. */
function entryRow(entry: AuditLogAlpha1, deletedIds: Set<string>): TemplateResult {
  const clickable = !deletedIds.has(entry.entityId);
  const className = computed(() =>
    clickable ? 'ob-audit__entry' : 'ob-audit__entry ob-audit__entry--disabled',
  );
  const action = actionConfig(entry.action);
  return html`<button
    type="button"
    class=${className}
    disabled=${computed(() => (clickable ? undefined : 'true'))}
    onclick=${(): void => {
      if (clickable) flyout.openTodoById(entry.entityId);
    }}
  >
    <p class="ob-audit__entry-title">${getEntryTitle(entry)}</p>
    ${entry.message ? html`<p class="ob-audit__entry-message">${entry.message}</p>` : ''}
    <p class="ob-audit__entry-meta">
      <span class="ob-audit__entry-action-icon">${action.icon}</span>${action.label} ·
      ${sourceIcon(entry.source)} · ${formatRelativeTime(entry.timestamp)}
    </p>
  </button>`;
}

/** The sidebar header: title, connection dot, collapse button. */
function sidebarHeader(connected: () => boolean): TemplateResult {
  return html`<header class="ob-audit__header">
    <div class="ob-audit__heading">
      <h2 class="ob-audit__title">Activity</h2>
      <span
        class=${computed(() => `ob-audit__dot${connected() ? ' ob-audit__dot--live' : ''}`)}
        title=${computed(() => (connected() ? 'Connected' : 'Disconnected'))}
      ></span>
    </div>
    <button
      type="button"
      class="ob-audit__collapse"
      data-testid="audit-collapse"
      title="Collapse sidebar"
      onclick=${(): void => auditSidebar.setExpanded(false)}
    >
      ${iconTemplate('close', '')}
    </button>
  </header>`;
}

/** One source filter chip. */
function sourceFilterChip(source: AuditSourceFilter, label: string): TemplateResult {
  return html`<button
    type="button"
    class=${computed(() =>
      auditSidebar.sourceFilter() === source
        ? 'ob-audit__filter ob-audit__filter--active'
        : 'ob-audit__filter',
    )}
    data-testid=${`audit-filter-${source}`}
    onclick=${(): void => auditSidebar.setSourceFilter(source)}
  >
    ${label}
  </button>`;
}

/** The source filter button row. */
function sourceFilterBar(): TemplateResult {
  return html`<div class="ob-audit__filters"
    >${SOURCE_FILTERS.map(({ source, label }) => sourceFilterChip(source, label))}</div>
  </div>`;
}

/** The expanded sidebar template. */
function sidebarTemplate(
  entries: () => AuditLogAlpha1[],
  deletedIds: () => Set<string>,
  connected: () => boolean,
): TemplateResult {
  return html`<aside class="ob-audit" data-testid="audit-sidebar">
    ${sidebarHeader(connected)} ${sourceFilterBar()}
    <div class="ob-audit__entries" data-testid="audit-entries">
      ${computed<readonly TemplateResult[]>(() => {
        const list = entries();
        if (list.length === 0) {
          const message =
            auditSidebar.sourceFilter() === 'all'
              ? 'No activity yet'
              : `No ${auditSidebar.sourceFilter()} activity`;
          return [html`<div class="ob-audit__empty">${message}</div>`];
        }
        return list.map((entry) => entryRow(entry, deletedIds()));
      })}
    </div>
    <div
      class="ob-audit__footer"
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
    class="ob-audit__collapsed"
    data-testid="audit-collapsed-toggle"
    title="Show activity log"
    onclick=${(): void => auditSidebar.setExpanded(true)}
  >
    ${iconTemplate('clipboard', '')}
  </button>`;
}

/** Stream client lifecycle shared by the mount effect. */
interface StreamLifecycle {
  client: AuditStreamClient | undefined;
  initialFetched: boolean;
  /** Live connection flag feeding the header dot (tracked). */
  connected: Signal<boolean>;
  /** Watcher of the client-connection signal. */
  connectionWatch: Effect | undefined;
}

/** Starts the SSE stream and the one-time initial fetch, merging buckets. */
function syncStreamData(lifecycle: StreamLifecycle): void {
  const token = authState.token.peek()?.token;
  if (lifecycle.client === undefined && token !== undefined) {
    const client = createAuditStreamClient({ token, maxEntriesPerSource: LIMIT_PER_SOURCE });
    lifecycle.client = client;
    lifecycle.connectionWatch?.dispose();
    // Tracked copy: the header dot re-renders when the connection flips.
    lifecycle.connectionWatch = effect((): void => {
      lifecycle.connected.set(client.connected());
    });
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
  lifecycle.connectionWatch?.dispose();
  lifecycle.connectionWatch = undefined;
  lifecycle.connected.set(false);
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
  ensureAuditStyles();
  const lifecycle: StreamLifecycle = {
    client: undefined,
    initialFetched: false,
    connected: signal<boolean>(false),
    connectionWatch: undefined,
  };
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
      ? sidebarTemplate(entries, deletedIdsOf(entries), () => lifecycle.connected())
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
