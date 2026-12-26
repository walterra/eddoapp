import { type QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createInvalidationScheduler } from './use_database_changes';
import { recentMutations } from './use_recent_mutations';

const createRefs = () => ({
  timer: { current: null as ReturnType<typeof setTimeout> | null },
  pending: { current: new Set<string>() },
});

describe('createInvalidationScheduler', () => {
  afterEach(() => {
    recentMutations.clear();
    vi.useRealTimers();
  });

  it('flushes rapid database changes through one invalidation cycle', () => {
    vi.useFakeTimers();
    const invalidateQueries = vi.fn();
    const onFlush = vi.fn();
    const scheduler = createInvalidationScheduler({
      queryClient: { invalidateQueries } as unknown as QueryClient,
      refs: createRefs(),
      onFlush,
    });

    for (let index = 0; index < 200; index += 1) {
      scheduler.schedule(`todo-${index}`);
    }
    vi.advanceTimersByTime(150);

    expect(invalidateQueries).toHaveBeenCalledTimes(2);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['todos'] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['activities'] });
    expect(onFlush).toHaveBeenCalledOnce();
    expect(onFlush).toHaveBeenCalledWith(200);
  });

  it('skips documents marked as recently mutated', () => {
    vi.useFakeTimers();
    const invalidateQueries = vi.fn();
    const onFlush = vi.fn();
    const scheduler = createInvalidationScheduler({
      queryClient: { invalidateQueries } as unknown as QueryClient,
      refs: createRefs(),
      onFlush,
    });

    recentMutations.add('local-todo');
    scheduler.schedule('local-todo');
    vi.advanceTimersByTime(150);

    expect(invalidateQueries).not.toHaveBeenCalled();
    expect(onFlush).not.toHaveBeenCalled();
    expect(recentMutations.has('local-todo')).toBe(false);
  });

  it('flushes pending changes immediately without waiting for the debounce', () => {
    vi.useFakeTimers();
    const invalidateQueries = vi.fn();
    const onFlush = vi.fn();
    const scheduler = createInvalidationScheduler({
      queryClient: { invalidateQueries } as unknown as QueryClient,
      refs: createRefs(),
      onFlush,
    });

    scheduler.schedule('todo-1');
    scheduler.schedule('todo-2');
    scheduler.flush();

    expect(invalidateQueries).toHaveBeenCalledTimes(2);
    expect(onFlush).toHaveBeenCalledWith(2);
    vi.advanceTimersByTime(150);
    expect(invalidateQueries).toHaveBeenCalledTimes(2);
  });

  it('does not invalidate when no changes are pending', () => {
    const invalidateQueries = vi.fn();
    const onFlush = vi.fn();
    const scheduler = createInvalidationScheduler({
      queryClient: { invalidateQueries } as unknown as QueryClient,
      refs: createRefs(),
      onFlush,
    });

    scheduler.flush();

    expect(invalidateQueries).not.toHaveBeenCalled();
    expect(onFlush).not.toHaveBeenCalled();
  });
});
