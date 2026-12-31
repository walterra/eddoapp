/**
 * Tests for the expandable subtask rows.
 */
import { clearResourceCache } from '@orditojs/core';
import { settle, waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';
import type { GridRow } from '@orditojs/core';

import { todoToRow } from './table_columns';
import {
  MAX_CHILD_DEPTH,
  createRowExpansion,
  expandRenderItems,
  groupChildrenById,
} from './table_expansion';
import type { RenderItem, TableRowItem } from './table_grouping';

function makeTodo(id: string, overrides: Partial<Todo> = {}): Todo {
  return {
    _id: id,
    _rev: '1-abc',
    active: {},
    completed: null,
    context: 'work',
    description: '',
    due: '2026-12-28',
    link: null,
    repeat: null,
    tags: [],
    title: id,
    version: 'alpha4',
    ...overrides,
  };
}

const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: vi.fn((key: string) => localStorageMock.store[key] ?? null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageMock.store[key] = value;
  }),
  removeItem: vi.fn((key: string) => {
    delete localStorageMock.store[key];
  }),
  clear: vi.fn(() => {
    localStorageMock.store = {};
  }),
  key: vi.fn(() => null),
  length: 0,
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function rowItem(id: string): TableRowItem {
  return { kind: 'row', row: todoToRow(makeTodo(id)) };
}

const rowIdFromField = (row: GridRow): string => String(row['id']);

beforeEach(() => {
  vi.stubGlobal('localStorage', localStorageMock);
});

afterEach(() => {
  clearResourceCache();
  vi.unstubAllGlobals();
});

describe('createRowExpansion', () => {
  it('toggles expansion per todo id', () => {
    const expansion = createRowExpansion();

    expect(expansion.isExpanded('a')).toBe(false);
    expansion.toggle('a');
    expect(expansion.isExpanded('a')).toBe(true);
    expansion.toggle('a');
    expect(expansion.expanded.peek().size).toBe(0);
  });

  it('replaces the children batches', () => {
    const expansion = createRowExpansion();
    const kids = [makeTodo('c1'), makeTodo('c2')];

    expansion.setChildren(new Map([['a', kids]]));

    expect(expansion.childrenByParent.peek().get('a')).toHaveLength(2);
    expansion.setChildren(new Map());
    expect(expansion.childrenByParent.peek().size).toBe(0);
  });
});

describe('groupChildrenById', () => {
  it('groups children by parent and skips orphans', () => {
    const grouped = groupChildrenById([
      makeTodo('c1', { parentId: 'a' }),
      makeTodo('orphan'),
      makeTodo('c2', { parentId: 'a' }),
    ]);

    expect(grouped.get('a')?.map((child) => child._id)).toEqual(['c1', 'c2']);
    expect(grouped.size).toBe(1);
  });
});

describe('expandRenderItems', () => {
  it('splices expanded children below their parent row', () => {
    const items: readonly RenderItem[] = [rowItem('a'), rowItem('b')];
    const children = new Map([['a', [makeTodo('c1', { parentId: 'a' })]]]);

    const expanded = expandRenderItems(items, children, new Set(['a']), rowIdFromField);

    expect(expanded.map((item) => describeItem(item))).toEqual(['row:a', 'child:c1@1', 'row:b']);
  });

  it('keeps collapsed rows childless', () => {
    const items: readonly RenderItem[] = [rowItem('a')];
    const children = new Map([['a', [makeTodo('c1', { parentId: 'a' })]]]);

    expect(expandRenderItems(items, children, new Set(), rowIdFromField)).toEqual(items);
  });

  it('recurses into expanded children up to MAX_CHILD_DEPTH', () => {
    const children = new Map<string, readonly Todo[]>([]);
    const allExpanded = new Set<string>(['root']);
    let parent = 'root';
    for (let depth = 1; depth <= MAX_CHILD_DEPTH + 2; depth += 1) {
      const kid = makeTodo(`kid${depth}`, { parentId: parent });
      children.set(parent, [kid]);
      allExpanded.add(kid._id);
      parent = kid._id;
    }

    const expanded = expandRenderItems([rowItem('root')], children, allExpanded, rowIdFromField);
    const childDepths = expanded
      .filter((item) => item.kind === 'child')
      .map((item) => (item as { depth: number }).depth);

    expect(childDepths.length).toBe(MAX_CHILD_DEPTH);
    expect(childDepths[childDepths.length - 1]).toBe(MAX_CHILD_DEPTH);
  });

  it('resolves parent ids through the resolver when the row lacks the id field', () => {
    const projected: TableRowItem = {
      kind: 'row',
      row: { title: 'beta', $rowId: 0 },
    };
    const children = new Map([['a', [makeTodo('c1', { parentId: 'a' })]]]);

    const expanded = expandRenderItems([projected], children, new Set(['a']), (row) =>
      String(row['title'] === 'beta' ? 'a' : row['$rowId']),
    );

    expect(expanded.map((item) => describeItem(item))).toEqual(['row:undefined', 'child:c1@1']);
  });
});

function describeItem(item: RenderItem): string {
  if (item.kind === 'row') return `row:${String(item.row['id'])}`;
  if (item.kind === 'child') return `child:${item.todo._id}@${item.depth}`;
  return `group:${item.context}`;
}

describe('controller children sync', () => {
  it('fetches the children of expanded parents through the keyed resource', async () => {
    const { createTodoTableController } = await import('./table_grid');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).includes('/api/todos/children')) {
          return jsonResponse({
            todos: [makeTodo('c1', { parentId: 'a', title: 'child one' })],
          });
        }
        return jsonResponse({ todos: [makeTodo('a'), makeTodo('b')] });
      }),
    );
    const controller = createTodoTableController('2026-12-21', '2026-12-28');
    await controller.refresh();
    await settle();

    controller.expansion.toggle('a');
    await waitFor(() => (controller.expansion.childrenByParent.peek().get('a')?.length ?? 0) === 1);

    const childItems = controller.grouped
      .slice(0, controller.grouped.count())
      .filter((item) => item.kind === 'child');
    expect(childItems).toHaveLength(1);

    controller.expansion.toggle('a');
    await waitFor(() => controller.expansion.childrenByParent.peek().size === 0);

    controller.dispose();
  });
});
