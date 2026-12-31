/**
 * The todo graph as an ordito external component.
 *
 * Wraps the React TodoGraph (React Flow) in the ordito external lifecycle:
 * `mount` renders the graph into the host element inside its provider stack
 * (highlight state plus the flyout bridge), `update` re-renders in place
 * with new props, and the returned teardown unmounts the React root.
 * `createAdaptedGraphSlot` wraps the external with `adapt` so callers get an
 * ordito component usable inside `html` templates, including signal-driven
 * props sources.
 */
import { adapt, type AdaptedComponent, type ExternalComponent } from '@orditojs/core';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { CompletionStatus } from '../../../components/status_filter';
import type { TimeRange } from '../../../components/time_range_filter';
import type { TimeTrackingStatus } from '../../../components/time_tracking_filter';
import { TodoGraph } from '../../../components/todo_graph';
import { HighlightProvider } from '../../../hooks/use_highlight_context';
import { TodoFlyoutProvider } from '../../../hooks/use_todo_flyout';

/** Props of the graph slot: the FilterBarSnapshot the shell passes today. */
export interface GraphSlotProps {
  currentDate: Date;
  selectedContexts: string[];
  selectedStatus: CompletionStatus;
  selectedTags: string[];
  selectedTimeRange: TimeRange;
  selectedTimeTracking: TimeTrackingStatus;
  timeZone: string;
}

/** In-place handle of one mounted graph render. */
export interface GraphRenderHandle {
  /** Apply a props change without remounting. */
  update(props: GraphSlotProps): void;
  /** Tear the render down. */
  dispose(): void;
}

/** Renders a graph into `el`; returns the update/dispose handle. */
export type GraphSlotRenderer = (el: Element, props: GraphSlotProps) => GraphRenderHandle;

/** Renders the React TodoGraph inside its provider stack. */
function renderTodoGraph(el: Element, props: GraphSlotProps): GraphRenderHandle {
  const root: Root = createRoot(el);
  const renderTree = (current: GraphSlotProps): void => {
    root.render(
      createElement(
        HighlightProvider,
        null,
        createElement(
          TodoFlyoutProvider,
          null,
          createElement(TodoGraph, {
            currentDate: current.currentDate,
            selectedContexts: current.selectedContexts,
            selectedStatus: current.selectedStatus,
            selectedTags: current.selectedTags,
            selectedTimeRange: current.selectedTimeRange,
            selectedTimeTracking: current.selectedTimeTracking,
          }),
        ),
      ),
    );
  };
  renderTree(props);
  return { dispose: () => root.unmount(), update: renderTree };
}

/**
 * Creates the graph slot external component.
 *
 * Tracks the render handle per host element so `update` re-renders the
 * mounted tree in place and the mount teardown disposes it.
 *
 * @param render graph renderer; defaults to the React TodoGraph render
 * @return the ordito external component for the todo graph
 */
export function createGraphSlot(
  render: GraphSlotRenderer = renderTodoGraph,
): ExternalComponent<GraphSlotProps> {
  const handles = new WeakMap<Element, GraphRenderHandle>();
  return {
    mount(el: Element, props: GraphSlotProps): () => void {
      const handle = render(el, props);
      handles.set(el, handle);
      return () => {
        handle.dispose();
        handles.delete(el);
      };
    },
    update(el: Element, props: GraphSlotProps): void {
      handles.get(el)?.update(props);
    },
  };
}

/**
 * Creates the adapted graph slot: an ordito component callable with plain
 * props or a signal-shaped props source.
 *
 * @param render graph renderer; defaults to the React TodoGraph render
 * @return the adapted component for `html` templates
 */
export function createAdaptedGraphSlot(
  render: GraphSlotRenderer = renderTodoGraph,
): AdaptedComponent<GraphSlotProps> {
  return adapt<GraphSlotProps>(createGraphSlot(render));
}
