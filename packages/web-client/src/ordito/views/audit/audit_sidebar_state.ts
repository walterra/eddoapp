/**
 * Audit sidebar state: expansion and source filter signals plus the
 * persistence hook (filter_bar_state / flyout_state pattern).
 */

import { signal, type Signal } from '@orditojs/core';

import type { AuditSource } from '@eddo/core-shared';

/** The sidebar source filter value ('all' clears the filter). */
export type AuditSourceFilter = AuditSource | 'all';

/** Reactive audit sidebar state and actions. */
export interface AuditSidebarState {
  readonly expanded: Signal<boolean>;
  readonly sourceFilter: Signal<AuditSourceFilter>;
  /** Expands or collapses the sidebar, notifying the persistence hook. */
  setExpanded(open: boolean): void;
  /** Flips the expansion state. */
  toggle(): void;
  /** Sets the source filter. */
  setSourceFilter(filter: AuditSourceFilter): void;
  /** Registers the persistence callback (profile preferences). */
  onExpandedChange(handler: ((open: boolean) => void) | undefined): void;
  /** Seeds expansion from stored preferences without persisting. */
  initExpanded(open: boolean): void;
  /** Resets the state (tests). */
  reset(): void;
}

/**
 * Creates an audit sidebar state instance.
 *
 * @return the reactive sidebar state
 */
export function createAuditSidebarState(): AuditSidebarState {
  const expanded = signal<boolean>(false);
  const sourceFilter = signal<AuditSourceFilter>('all');
  let persistence: ((open: boolean) => void) | undefined;

  return {
    expanded,
    sourceFilter,
    setExpanded: (open): void => {
      expanded.set(open);
      persistence?.(open);
    },
    toggle: (): void => {
      const next = !expanded.peek();
      expanded.set(next);
      persistence?.(next);
    },
    setSourceFilter: (filter): void => sourceFilter.set(filter),
    onExpandedChange: (handler): void => {
      persistence = handler;
    },
    initExpanded: (open): void => expanded.set(open),
    reset: (): void => {
      expanded.set(false);
      sourceFilter.set('all');
      persistence = undefined;
    },
  };
}

/** The module-level audit sidebar state shared by host and sidebar. */
export const auditSidebar: AuditSidebarState = createAuditSidebarState();
