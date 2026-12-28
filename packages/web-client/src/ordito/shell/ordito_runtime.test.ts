/**
 * Tests for the singleton ordito runtime.
 */
import { effect, getAsyncContext, signal, startTracing } from '@orditojs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { startChangesBridge } from '../changes_bridge';

import {
  createOrditoRuntime,
  disposeOrditoRuntime,
  getOrditoRuntime,
  runInCorrelatedScope,
  runInOrditoScope,
} from './ordito_runtime';

vi.mock('../changes_bridge', () => ({
  startChangesBridge: vi.fn(() => ({ close: vi.fn() })),
}));

beforeEach(() => {
  vi.mocked(startChangesBridge).mockClear();
});

afterEach(() => {
  disposeOrditoRuntime();
});

describe('getOrditoRuntime', () => {
  it('starts the changes bridge exactly once across repeated access', () => {
    const first = getOrditoRuntime();
    const second = getOrditoRuntime();

    expect(second).toBe(first);
    expect(startChangesBridge).toHaveBeenCalledTimes(1);
    expect(first.isRunning()).toBe(true);
  });

  it('recreates the runtime after dispose', () => {
    const first = getOrditoRuntime();
    disposeOrditoRuntime();
    const second = getOrditoRuntime();

    expect(second).not.toBe(first);
    expect(startChangesBridge).toHaveBeenCalledTimes(2);
  });
});

describe('dispose', () => {
  it('closes the bridge once and stops reporting running', () => {
    const runtime = getOrditoRuntime();
    runtime.dispose();
    runtime.dispose();

    expect(runtime.isRunning()).toBe(false);
    expect(vi.mocked(startChangesBridge).mock.results[0]?.value.close).toHaveBeenCalledTimes(1);
  });

  it('disposes effects created inside runInOrditoScope', () => {
    const runtime = createOrditoRuntime();
    let cleanups = 0;
    runtime.runInOrditoScope(() => {
      effect((onCleanup) => {
        onCleanup(() => {
          cleanups += 1;
        });
      });
    });

    expect(cleanups).toBe(0);
    runtime.dispose();
    expect(cleanups).toBe(1);
  });

  it('does not dispose effects created outside the scope', () => {
    let cleanups = 0;
    effect((onCleanup) => {
      onCleanup(() => {
        cleanups += 1;
      });
    });

    getOrditoRuntime().dispose();
    expect(cleanups).toBe(0);
  });
});

describe('runInOrditoScope', () => {
  it('returns the wrapped function result', () => {
    expect(runInOrditoScope(() => 42)).toBe(42);
  });
});

describe('runInCorrelatedScope', () => {
  it('keeps the carrier active for effects created and re-run inside it', async () => {
    const carrier = { traceId: 'mount-1' };
    const seen: unknown[] = [];
    const counter = signal(0);

    runInCorrelatedScope(carrier, () => {
      effect(() => {
        counter();
        seen.push(getAsyncContext());
      });
    });

    expect(seen).toEqual([carrier]);

    // Scheduled re-run restores the creation-time context, so fetch spans
    // started in later bodies still carry the interaction's correlation.
    counter.set(1);
    await Promise.resolve();

    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(carrier);
    expect(getAsyncContext()).toBeNull();
  });

  it('effect runs are observable through ordito tracing', async () => {
    const trace = startTracing();
    const counter = signal(0);

    runInCorrelatedScope({ traceId: 'traced' }, () => {
      effect(() => {
        counter();
      });
    });
    const before = trace.effectRuns();

    counter.set(1);
    await Promise.resolve();

    expect(trace.effectRuns()).toBe(before + 1);
    trace.stop();
  });
});
