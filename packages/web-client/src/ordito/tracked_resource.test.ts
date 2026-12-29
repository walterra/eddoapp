/**
 * Tests for the tracked resource factory: fetch-tracker recording and the
 * default swr window that throttles background revalidation churn.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isKeyFetching, resetFetchTracker } from './fetch_tracker';
import { trackedResource } from './tracked_resource';

let clockNow: number;

beforeEach(() => {
  clockNow = 1_000_000;
});

afterEach(() => {
  resetFetchTracker();
});

describe('trackedResource', () => {
  it('records inflight fetches in the fetch tracker', async () => {
    let release: (() => void) | undefined;
    const held = trackedResource<string>(
      () =>
        new Promise<string>((resolve) => {
          release = () => resolve('done');
        }),
      { key: 'tracked' },
    );

    void held.refresh();
    expect(isKeyFetching('tracked')).toBe(true);

    release?.();
    await held.refresh();
    expect(isKeyFetching('tracked')).toBe(false);
  });

  it('defaults to a 30s swr window: settled reads do not refetch inside it', async () => {
    let fetches = 0;
    const res = trackedResource<string>(
      async () => {
        fetches += 1;
        return 'data';
      },
      { key: 'windowed', now: () => clockNow },
    );

    await res.refresh();
    expect(fetches).toBe(1);

    // Reads inside the window revalidate nothing, however often they run.
    clockNow += 10_000;
    res();
    res();
    clockNow += 19_000;
    res();
    expect(fetches).toBe(1);

    // Past the window a read fires one background revalidation.
    clockNow += 2_000;
    res();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetches).toBe(2);
  });

  it('honors an explicit swr window from the caller', async () => {
    let fetches = 0;
    const res = trackedResource<string>(
      async () => {
        fetches += 1;
        return 'data';
      },
      { key: 'custom', swr: 0, now: () => clockNow },
    );

    await res.refresh();
    clockNow += 1;
    res();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetches).toBe(2);
  });
});
