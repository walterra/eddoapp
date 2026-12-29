/**
 * Tests for the content container: the view-mode switch mounts the right
 * island (or the adapted graph slot), range/timezone changes remount the
 * island with fresh settings, graph prop changes update in place without
 * remounting, and teardown leaves no mounts behind.
 */
import { settle } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { registerIsland } from '../../shell/ordito_islands';
import { filterBar, resetFilterBarState } from '../filter_bar/filter_bar_state';
import { peekOrditoIslandSettings } from '../island_settings';
import { mountContentContainer } from './content_container';

/** Spy surface of the fake island/graph mounts. */
interface MountSpy {
  mount(el: Element): () => void;
  mounts: Element[];
  teardowns: number;
}

/** Creates a mount spy recording each mount and teardown. */
function createMountSpy(): MountSpy {
  const spy: MountSpy = {
    mounts: [],
    teardowns: 0,
    mount: (): (() => void) => () => spy.teardowns++,
  };
  return spy;
}

/** Registers a fake island view for a name. */
function fakeIsland(name: string, spy: MountSpy): void {
  registerIsland(name, async () => (el: Element): (() => void) => {
    spy.mounts.push(el);
    return spy.mount(el);
  });
}

const boardSpy = createMountSpy();
const tableSpy = createMountSpy();
const graphMounts: Element[] = [];
const graphUpdates: unknown[][] = [];
let graphTeardowns = 0;

/** Fake graph slot: an ExternalComponent recording mount/update/dispose. */
vi.mock('../graph_slot/graph_slot', () => ({
  createGraphSlot: () => ({
    mount: (el: Element, _props: unknown): (() => void) => {
      graphMounts.push(el);
      return (): void => {
        graphTeardowns++;
      };
    },
    update: (_el: Element, props: unknown): void => {
      graphUpdates.push([props]);
    },
  }),
}));

let container: HTMLElement;
let dispose: (() => void) | undefined;

/** Mounts the container and settles the first island render. */
async function mountContainer(): Promise<void> {
  dispose = mountContentContainer(container);
  await settle();
}

beforeEach(() => {
  resetFilterBarState();
  boardSpy.mounts.length = 0;
  boardSpy.teardowns = 0;
  tableSpy.mounts.length = 0;
  tableSpy.teardowns = 0;
  graphMounts.length = 0;
  graphUpdates.length = 0;
  graphTeardowns = 0;
  fakeIsland('todo-board', boardSpy);
  fakeIsland('todo-table', tableSpy);
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(() => {
  dispose?.();
  dispose = undefined;
  container.remove();
});

describe('view-mode switching', () => {
  it('mounts the table island for the default mode', async () => {
    await mountContainer();
    const marker = container.querySelector('[data-ordito-island="todo-table"]');
    expect(marker).not.toBeNull();
    expect(tableSpy.mounts.length).toBe(1);
  });

  it('switches kanban -> table -> graph -> kanban without stale mounts', async () => {
    await mountContainer();
    filterBar.setViewMode('kanban');
    await settle();
    expect(container.querySelector('[data-ordito-island="todo-board"]')).not.toBeNull();
    expect(container.querySelector('[data-ordito-island="todo-table"]')).toBeNull();
    expect(boardSpy.mounts.length).toBe(1);
    expect(tableSpy.teardowns).toBe(1);

    filterBar.setViewMode('graph');
    await settle();
    expect(container.querySelector('[data-ordito-island]')).toBeNull();
    expect(graphMounts.length).toBe(1);

    filterBar.setViewMode('kanban');
    await settle();
    expect(container.querySelector('[data-ordito-island="todo-board"]')).not.toBeNull();
    expect(boardSpy.mounts.length).toBe(2);
    expect(graphTeardowns).toBe(1);
  });
});

describe('range changes', () => {
  it('remounts the island with a fresh settings snapshot', async () => {
    filterBar.setViewMode('kanban');
    await mountContainer();
    const next = new Date('2026-01-15T09:00:00Z');
    filterBar.setCurrentDate(next);
    await settle();
    expect(boardSpy.mounts.length).toBe(2);
    expect(boardSpy.teardowns).toBe(1);
    expect(peekOrditoIslandSettings()?.now.getTime()).toBe(next.getTime());
  });

  it('updates the graph through props without remounting', async () => {
    filterBar.setViewMode('graph');
    await mountContainer();
    expect(graphMounts.length).toBe(1);

    filterBar.toggleTag('gtd:next');
    await settle();
    expect(graphMounts.length).toBe(1);
    expect(graphUpdates.length).toBe(1);

    filterBar.setCurrentDate(new Date('2026-02-02T09:00:00Z'));
    await settle();
    expect(graphMounts.length).toBe(1);
    expect(graphTeardowns).toBe(0);
  });
});

describe('teardown', () => {
  it('disposes the active mount and the watch effect', async () => {
    await mountContainer();
    dispose?.();
    dispose = undefined;
    expect(tableSpy.teardowns).toBe(1);
    expect(container.children.length).toBe(0);
    filterBar.setViewMode('kanban');
    await settle();
    expect(boardSpy.mounts.length).toBe(0);
  });
});
