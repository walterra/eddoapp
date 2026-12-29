/**
 * Lifecycle tests for the graph slot external component. A stub renderer
 * stands in for the React Flow graph so jsdom never mounts @xyflow; the
 * assertions cover mount, in-place update, dispose, and signal-driven props
 * updates through adapt.
 */
import { adapt, signal } from '@orditojs/core';
import { describe, expect, it, vi, type Mock } from 'vitest';

import { createGraphSlot, type GraphRenderHandle, type GraphSlotProps } from './graph_slot';

/** Builds graph slot props for tests. */
function makeProps(overrides: Partial<GraphSlotProps> = {}): GraphSlotProps {
  return {
    currentDate: new Date('2026-06-01T00:00:00Z'),
    selectedContexts: ['work'],
    selectedStatus: 'all',
    selectedTags: ['gtd:next'],
    selectedTimeRange: { type: 'current-week' },
    selectedTimeTracking: 'all',
    timeZone: 'UTC',
    ...overrides,
  };
}

/** One stub render handle with recorded update/dispose calls. */
interface StubHandle extends GraphRenderHandle {
  readonly update: Mock<(props: GraphSlotProps) => void>;
  readonly dispose: Mock<() => void>;
}

/** Builds a stub renderer recording every mount, update, and dispose. */
function createStubRenderer(): {
  readonly handles: StubHandle[];
  readonly renders: { readonly el: Element; readonly props: GraphSlotProps }[];
  readonly render: (el: Element, props: GraphSlotProps) => GraphRenderHandle;
} {
  const renders: { el: Element; props: GraphSlotProps }[] = [];
  const handles: StubHandle[] = [];
  const render = (el: Element, props: GraphSlotProps): GraphRenderHandle => {
    renders.push({ el, props });
    const handle: StubHandle = {
      dispose: vi.fn(() => undefined),
      update: vi.fn((_props: GraphSlotProps) => undefined),
    };
    handles.push(handle);
    return handle;
  };
  return { handles, render, renders };
}

describe('createGraphSlot', () => {
  it('mounts the graph into the host element', () => {
    const stub = createStubRenderer();
    const slot = createGraphSlot(stub.render);
    const el = document.createElement('div');
    const props = makeProps();
    slot.mount(el, props);
    expect(stub.renders).toHaveLength(1);
    expect(stub.renders[0]).toEqual({ el, props });
  });

  it('updates the mounted render in place when props change', () => {
    const stub = createStubRenderer();
    const slot = createGraphSlot(stub.render);
    const el = document.createElement('div');
    slot.mount(el, makeProps());
    const next = makeProps({ selectedStatus: 'completed' });
    slot.update?.(el, next, ['selectedStatus']);
    expect(stub.renders).toHaveLength(1);
    expect(stub.handles[0]?.update).toHaveBeenCalledWith(next);
  });

  it('disposes the render handle on teardown', () => {
    const stub = createStubRenderer();
    const slot = createGraphSlot(stub.render);
    const el = document.createElement('div');
    const dispose = slot.mount(el, makeProps());
    dispose?.();
    expect(stub.handles[0]?.dispose).toHaveBeenCalledTimes(1);
  });

  it('ignores updates for unmounted elements', () => {
    const stub = createStubRenderer();
    const slot = createGraphSlot(stub.render);
    slot.update?.(document.createElement('div'), makeProps(), ['timeZone']);
    expect(stub.handles).toHaveLength(0);
  });
});

describe('adapted graph slot', () => {
  it('renders once with a plain props object', () => {
    const stub = createStubRenderer();
    const adapted = adapt(createGraphSlot(stub.render));
    const result = adapted(makeProps());
    expect(stub.renders).toHaveLength(1);
    result.dispose();
    expect(stub.handles[0]?.dispose).toHaveBeenCalledTimes(1);
  });

  it('drives in-place updates from a signal props source', async () => {
    const stub = createStubRenderer();
    const adapted = adapt(createGraphSlot(stub.render));
    const source = signal(makeProps());
    const result = adapted(source);
    expect(stub.renders).toHaveLength(1);
    expect(stub.handles[0]?.update).not.toHaveBeenCalled();
    const next = makeProps({ selectedContexts: ['private'] });
    source.set(next);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(stub.renders).toHaveLength(1);
    expect(stub.handles[0]?.update).toHaveBeenCalledWith(next);
    result.dispose();
    expect(stub.handles[0]?.dispose).toHaveBeenCalledTimes(1);
  });

  it('skips prop writes that change nothing', async () => {
    const stub = createStubRenderer();
    const adapted = adapt(createGraphSlot(stub.render));
    const source = signal(makeProps());
    const result = adapted(source);
    source.set(source.peek());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(stub.handles[0]?.update).not.toHaveBeenCalled();
    result.dispose();
  });
});
