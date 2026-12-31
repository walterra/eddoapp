/**
 * Expandable subtask rows for the ordito table.
 *
 * The React table expands rows in place (components/todo_table_child_row.tsx
 * + todo_table_expand_toggle.tsx): an expanded row's children render as
 * indented rows below it, recursively up to a fixed depth. This module owns
 * the expansion state, the per-parent children batches, and the pure
 * flattening of grouped render items into rows plus expanded children.
 *
 * Expansion is a hybrid over the grid's native `groupBy`: native groupBy
 * items host no child rows, so expanded children are spliced in as
 * row-level injections around the grouped render items — do not move the
 * flattening into the grid grouping.
 */

import { signal, type GridRow, type Signal } from '@orditojs/core';

import type { Todo } from '@eddo/core-shared';

import type { RenderItem } from './table_grouping';

/** Maximum nesting depth of expanded subtask rows, mirroring React's MAX_DEPTH. */
export const MAX_CHILD_DEPTH = 10;

/** Expansion state plus the fetched children batches of the table view. */
export interface RowExpansion {
  /** Todo ids whose children render below their row. */
  readonly expanded: Signal<ReadonlySet<string>>;
  /** Fetched children keyed by parent todo id. */
  readonly childrenByParent: Signal<ReadonlyMap<string, readonly Todo[]>>;
  /** Toggles the expansion of one todo id. */
  toggle(todoId: string): void;
  /** Reports whether one todo id is expanded. */
  isExpanded(todoId: string): boolean;
  /** Replaces the children batches (called when the batch resource settles). */
  setChildren(children: ReadonlyMap<string, readonly Todo[]>): void;
}

/** Creates the row expansion state. */
export function createRowExpansion(): RowExpansion {
  const expanded = signal<ReadonlySet<string>>(new Set());
  const childrenByParent = signal<ReadonlyMap<string, readonly Todo[]>>(new Map());
  return {
    expanded,
    childrenByParent,
    toggle: (todoId: string): void => {
      const next = new Set(expanded.peek());
      if (next.has(todoId)) next.delete(todoId);
      else next.add(todoId);
      expanded.set(next);
    },
    isExpanded: (todoId: string): boolean => expanded.peek().has(todoId),
    setChildren: (children: ReadonlyMap<string, readonly Todo[]>): void => {
      childrenByParent.set(new Map(children));
    },
  };
}

/**
 * Groups children by their parent id.
 *
 * @param children children todos with parentId set
 * @return map of parentId -> its children in source order
 */
export function groupChildrenById(children: readonly Todo[]): ReadonlyMap<string, readonly Todo[]> {
  const byParent = new Map<string, Todo[]>();
  for (const child of children) {
    if (!child.parentId) continue;
    const existing = byParent.get(child.parentId);
    if (existing) existing.push(child);
    else byParent.set(child.parentId, [child]);
  }
  return byParent as ReadonlyMap<string, readonly Todo[]>;
}

/** Builds the child rows of one expanded parent, recursively. */
function childItems(
  parentId: string,
  depth: number,
  childrenByParent: ReadonlyMap<string, readonly Todo[]>,
  expanded: ReadonlySet<string>,
): readonly RenderItem[] {
  if (depth >= MAX_CHILD_DEPTH || !expanded.has(parentId)) return [];
  const kids = childrenByParent.get(parentId) ?? [];
  return kids.flatMap((kid) => [
    { kind: 'child', todo: kid, depth: depth + 1 } as const,
    ...childItems(kid._id, depth + 1, childrenByParent, expanded),
  ]);
}

/**
 * Flattens grouped render items, splicing expanded rows' children below them.
 *
 * Projected rows may lack the id column, so the parent todo id resolves
 * through the injected resolver (source todos) instead of the row.
 *
 * @param items grouped render items (headers and rows)
 * @param childrenByParent fetched children keyed by parent id
 * @param expanded expanded todo ids
 * @param resolveTodoId resolves the todo id behind one projected grid row
 * @return render items with expanded children spliced in, depth-capped
 */
export function expandRenderItems(
  items: readonly RenderItem[],
  childrenByParent: ReadonlyMap<string, readonly Todo[]>,
  expanded: ReadonlySet<string>,
  resolveTodoId: (row: GridRow) => string,
): readonly RenderItem[] {
  return items.flatMap((item) => {
    if (item.kind !== 'row') return [item];
    return [item, ...childItems(resolveTodoId(item.row), 0, childrenByParent, expanded)];
  });
}
