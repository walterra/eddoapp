/**
 * Arrow-key period navigation for the ordito filter bar.
 *
 * React parity: use_date_navigation_keys.ts — ArrowLeft/ArrowRight step the
 * period, disabled while typing in a form control, while modifier keys are
 * held, and for the all-time range.
 */

import { effect, type Signal } from '@orditojs/core';

import type { TimeRange } from './filter_bar_types';

/** Checks whether typing should win over navigation (React parity). */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.isContentEditable ||
    target.closest('[contenteditable="true"]') !== null
  );
}

/** Checks whether a keyboard event should navigate. */
export function shouldNavigate(
  event: KeyboardEvent,
  timeRange: TimeRange,
): 'prev' | 'next' | undefined {
  if (timeRange.type === 'all-time') return undefined;
  if (event.metaKey || event.ctrlKey || event.altKey) return undefined;
  if (isTypingTarget(event.target)) return undefined;
  if (event.key === 'ArrowLeft') return 'prev';
  if (event.key === 'ArrowRight') return 'next';
  return undefined;
}

/**
 * Wires document-level arrow keys to period navigation.
 *
 * @param timeRange the selected time range (reactive)
 * @param onNavigate the navigation callback
 * @return disposer removing the listener
 */
export function wirePeriodNavigationKeys(
  timeRange: Signal<TimeRange>,
  onNavigate: (direction: 'prev' | 'next') => void,
): () => void {
  let disposeListener: (() => void) | undefined;
  const handle = effect((onCleanup) => {
    disposeListener?.();
    const range = timeRange();
    if (range.type === 'all-time') return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      const direction = shouldNavigate(event, range);
      if (!direction) return;
      event.preventDefault();
      onNavigate(direction);
    };
    document.addEventListener('keydown', handleKeyDown);
    disposeListener = () => document.removeEventListener('keydown', handleKeyDown);
    onCleanup(() => {
      disposeListener?.();
      disposeListener = undefined;
    });
  });
  return () => handle.dispose();
}
