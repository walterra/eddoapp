import { resource, resourceKey } from '@orditojs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createInvalidationScheduler } from './use_database_changes';
import { recentMutations } from './use_recent_mutations';

const createRefs = () => ({
  timer: { current: null as ReturnType<typeof setTimeout> | null },
  pending: { current: new Set<string>() },
});

/** Seeds a settled ["todos"] resource whose fetcher counts invalidations. */
async function seedTodosResource(fetcher: () => Promise<string[]>) {
  const resourceKeyString = resourceKey('todos', 'byDueDate', 'test', 'range');
  const source = resource(fetcher, { key: resourceKeyString });
  await source.refresh();
  return { fetcher, source };
}

describe('createInvalidationScheduler', () => {
  afterEach(() => {
    recentMutations.clear();
    vi.useRealTimers();
  });

  it('flushes rapid database changes through one invalidation cycle', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => ['todo-1']);
    await seedTodosResource(fetcher);
    const onFlush = vi.fn();
    const scheduler = createInvalidationScheduler({ refs: createRefs(), onFlush });

    for (let index = 0; index < 200; index += 1) {
      scheduler.schedule(`todo-${index}`);
    }
    await vi.advanceTimersByTimeAsync(150);

    // One invalidation cycle revalidated the settled todos resource once
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(onFlush).toHaveBeenCalledOnce();
    expect(onFlush).toHaveBeenCalledWith(200);
  });

  it('skips documents marked as recently mutated', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => ['todo-1']);
    await seedTodosResource(fetcher);
    const onFlush = vi.fn();
    const scheduler = createInvalidationScheduler({ refs: createRefs(), onFlush });

    recentMutations.add('local-todo');
    scheduler.schedule('local-todo');
    await vi.advanceTimersByTimeAsync(150);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(onFlush).not.toHaveBeenCalled();
    expect(recentMutations.has('local-todo')).toBe(false);
  });

  it('flushes pending changes immediately without waiting for the debounce', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => ['todo-1']);
    await seedTodosResource(fetcher);
    const onFlush = vi.fn();
    const scheduler = createInvalidationScheduler({ refs: createRefs(), onFlush });

    scheduler.schedule('todo-1');
    scheduler.schedule('todo-2');
    scheduler.flush();
    await vi.advanceTimersByTimeAsync(0);

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(onFlush).toHaveBeenCalledWith(2);
    await vi.advanceTimersByTimeAsync(150);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('does not invalidate when no changes are pending', () => {
    const onFlush = vi.fn();
    const scheduler = createInvalidationScheduler({ refs: createRefs(), onFlush });

    scheduler.flush();

    expect(onFlush).not.toHaveBeenCalled();
  });
});
