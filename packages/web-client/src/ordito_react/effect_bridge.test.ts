/**
 * Tests for the effect subscription bridge.
 */

import { signal } from '@orditojs/core';
import { describe, expect, it, vi } from 'vitest';

import { subscribeViaEffect } from './effect_bridge';

/** Awaits one kernel scheduler flush (effect re-runs run on microtasks). */
function flush(): Promise<void> {
  return Promise.resolve();
}

describe('subscribeViaEffect', () => {
  it('runs the read synchronously and calls onChange once on subscribe', () => {
    const source = signal(1);
    const onChange = vi.fn();

    const unsubscribe = subscribeViaEffect(() => source(), onChange);

    expect(onChange).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('calls onChange again after a tracked dependency changes', async () => {
    const source = signal('a');
    const onChange = vi.fn();

    const unsubscribe = subscribeViaEffect(() => source(), onChange);

    source.set('b');
    await flush();

    expect(onChange).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('stops calling onChange after unsubscribe', async () => {
    const source = signal(0);
    const onChange = vi.fn();

    const unsubscribe = subscribeViaEffect(() => source(), onChange);
    unsubscribe();
    const callsAfterUnsubscribe = onChange.mock.calls.length;

    source.set(1);
    await flush();

    expect(onChange).toHaveBeenCalledTimes(callsAfterUnsubscribe);
  });

  it('re-runs once per batch of writes', async () => {
    const first = signal(0);
    const second = signal(0);
    const onChange = vi.fn();

    const unsubscribe = subscribeViaEffect(() => first() + second(), onChange);

    first.set(1);
    second.set(1);
    await flush();

    expect(onChange).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
