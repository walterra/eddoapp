/**
 * Subtask count trigger and anchored children popover for the ordito table.
 *
 * The trigger is app-owned so its accessible title and test hook survive
 * ordito's nested-template mount order. Each opening creates a fresh portal
 * body; outside click and Escape dispose that body through the overlay API.
 */

import {
  computed,
  html,
  signal,
  type OverlayResult,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';
import { popover } from '@orditojs/ui-components';

import type { Todo } from '@eddo/core-shared';

import { flyout } from '../flyout/flyout_state';
import type { SubtaskCount } from './children';
import { childTodosResource } from './children';

/** Surface the subtasks cell reads from the controller. */
export interface SubtaskCountsSurface {
  readonly subtaskCounts: Signal<ReadonlyMap<string, SubtaskCount>>;
}

/** Renders one clickable subtask line inside the popover. */
function subtaskLine(child: Todo, onSelect: (todo: Todo) => void): TemplateResult {
  const completed = child.completed !== null;
  return html`<li class=${completed ? 'table-subtask table-subtask--done' : 'table-subtask'}>
    <button type="button" class="table-subtask__button" onclick=${() => onSelect(child)}>
      ${completed ? '\u2611' : '\u2610'} ${child.title}
    </button>
  </li>`;
}

/**
 * Builds the subtasks popover body for one parent todo.
 *
 * @param parentId the parent todo id
 * @param onSelect optional child-selection hook; defaults to opening the flyout
 * @return a signal-driven popover body template
 */
export function subtasksPopoverContent(
  parentId: string,
  onSelect?: (todo: Todo) => void,
): TemplateResult {
  const children = signal<readonly Todo[]>([]);
  const settled = signal(false);
  const loadingClass = computed(() =>
    settled() ? 'table-popover-note table-cell-hidden' : 'table-popover-note',
  );
  const emptyClass = computed(() =>
    settled() && children().length === 0
      ? 'table-popover-note'
      : 'table-popover-note table-cell-hidden',
  );
  const completed = computed(() => children().filter((todo) => todo.completed !== null).length);
  const select = (child: Todo): void => {
    onSelect?.(child);
    flyout.openTodo(child);
  };
  const lines = computed(() =>
    [...children()]
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((child) => subtaskLine(child, select)),
  );
  void childTodosResource([parentId])
    .refresh()
    .then((state) => {
      if (state.data !== undefined) children.set(state.data);
      settled.set(true);
    })
    .catch(() => {
      children.set([]);
      settled.set(true);
    });
  return html`<div class="table-subtasks-popover" data-testid="subtasks-popover">
    <div class="table-subtasks-popover__header">
      <span>Subtasks</span>
      <span>${computed(() => `${completed()}/${children().length} completed`)}</span>
    </div>
    <p class=${loadingClass}>Loading...</p>
    <p class=${emptyClass}>No subtasks.</p>
    <ul class="table-subtask-list">
      ${lines}
    </ul>
  </div>`;
}

/** Dependencies for the app-owned subtask trigger. */
interface SubtaskTriggerDeps {
  readonly surface: SubtaskCountsSurface;
  readonly todo: Todo;
  readonly open: Signal<boolean>;
  readonly onToggle: (anchor: Element) => void;
}

/** The trigger template and its stable anchor element. */
interface SubtaskTrigger {
  readonly template: TemplateResult;
  readonly anchor: Element;
}

/** Builds the accessible count trigger without relying on a nested ref. */
function subtaskTrigger(deps: SubtaskTriggerDeps): SubtaskTrigger {
  const { surface, todo, open, onToggle } = deps;
  const label = computed(() => {
    const count = surface.subtaskCounts().get(todo._id);
    return count === undefined || count.total === 0 ? '-' : `${count.completed}/${count.total}`;
  });
  const title = computed(() => {
    const count = surface.subtaskCounts().get(todo._id);
    return `${count?.completed ?? 0} of ${count?.total ?? 0} subtasks completed`;
  });
  let anchor: Element | null = null;
  const template = html`<button
    type="button"
    class="oc-popover__trigger cell-subtasks table-cell"
    aria-haspopup="dialog"
    aria-expanded=${computed(() => String(open()))}
    title=${title}
    data-testid="subtasks-trigger"
    onclick=${() => {
      if (anchor !== null) onToggle(anchor);
    }}
  >
    ${label}
  </button>`;
  anchor = template.fragment.querySelector('.oc-popover__trigger');
  if (anchor === null) throw new Error('Subtasks trigger could not be created.');
  return { template, anchor };
}

/** Opens a fresh children popover anchored to the supplied trigger. */
function openTableSubtasksPopover(
  parentId: string,
  anchor: Element,
  close: () => void,
): () => void {
  let handle: OverlayResult | undefined;
  let disposed = false;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    handle?.dispose();
    handle = undefined;
  };
  handle = popover({
    anchor,
    content: subtasksPopoverContent(parentId, close),
    placement: 'bottom-start',
    class: 'table-popover',
    dismissOnOutsideClick: true,
    dismissOnEscape: true,
    onDismiss: close,
    isTargetOutside: (target): boolean => {
      if (target === anchor) return false;
      return handle === undefined || !handle.element.contains(target as Node | null);
    },
  });
  return dispose;
}

/**
 * Subtasks cell: count trigger opening the children popover.
 *
 * @param surface controller surface exposing subtask counts
 * @param todo the parent todo
 * @return a cell template
 */
export function subtasksCell(surface: SubtaskCountsSurface, todo: Todo): TemplateResult {
  const open = signal(false);
  let closePopover: (() => void) | undefined;
  const close = (): void => {
    open.set(false);
    closePopover?.();
    closePopover = undefined;
  };
  const toggle = (anchor: Element): void => {
    if (open()) {
      close();
      return;
    }
    open.set(true);
    closePopover = openTableSubtasksPopover(todo._id, anchor, close);
  };
  const trigger = subtaskTrigger({ surface, todo, open, onToggle: toggle });
  return html`<span
    class="table-subtasks-wrap"
    ref=${(element: Element | null): (() => void) | void => (element === null ? close() : close)}
  >
    ${trigger.template}
  </span>`;
}
