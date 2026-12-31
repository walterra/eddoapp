/**
 * Tests for popover dismissal: outside mousedown and Escape close,
 * inside clicks never do, and detach() stops everything.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { attachPopoverDismiss } from './popover_dismiss';

const handles: Array<{ detach(): void }> = [];

function attach(onDismiss: () => void) {
  const element = document.createElement('div');
  const inside = document.createElement('span');
  element.append(inside);
  document.body.append(element);
  const handle = attachPopoverDismiss(element, onDismiss);
  handles.push(handle);
  return { element, inside, handle };
}

function mousedown(target: EventTarget): void {
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
}

function pressEscape(): void {
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

afterEach(() => {
  for (const handle of handles.splice(0)) handle.detach();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('attachPopoverDismiss', () => {
  it('dismisses on mousedown outside the popover', () => {
    const onDismiss = vi.fn();
    const { element } = attach(onDismiss);

    mousedown(document.body);
    expect(onDismiss).toHaveBeenCalledTimes(1);

    mousedown(element);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('never dismisses on mousedown inside the popover', () => {
    const onDismiss = vi.fn();
    const { inside } = attach(onDismiss);

    mousedown(inside);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('dismisses on Escape from anywhere', () => {
    const onDismiss = vi.fn();
    attach(onDismiss);

    pressEscape();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('ignores other keys', () => {
    const onDismiss = vi.fn();
    attach(onDismiss);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('detach() removes both listeners and is idempotent', () => {
    const onDismiss = vi.fn();
    const { handle } = attach(onDismiss);

    handle.detach();
    handle.detach();
    mousedown(document.body);
    pressEscape();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
