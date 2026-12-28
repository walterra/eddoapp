/**
 * Tests for island registration and the mountOrditoIslands entry point.
 */
import { isIslandMounted } from '@orditojs/core';
import { waitFor } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IslandViewMount } from './ordito_islands';

import { mountOrditoIslands, registerIsland } from './ordito_islands';
import { UI_STYLE_ID } from './style_injection';

const disposers: Array<() => void> = [];

/** Creates a host container with one marker element in the document. */
function makeHost(name: string): { container: HTMLElement; marker: HTMLElement } {
  const container = document.createElement('div');
  document.body.append(container);
  const marker = document.createElement('div');
  marker.setAttribute('data-ordito-island', name);
  container.append(marker);
  return { container, marker };
}

/** Stub view: paints into el, teardown clears it and counts the call. */
function makeStubView(calls: { mounts: number; teardowns: number }): IslandViewMount {
  return (el) => {
    calls.mounts += 1;
    el.textContent = 'stub-view';
    return () => {
      calls.teardowns += 1;
      el.textContent = '';
    };
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  for (const dispose of disposers) dispose();
  disposers.length = 0;
  document.body.replaceChildren();
  document.getElementById(UI_STYLE_ID)?.remove();
  vi.restoreAllMocks();
});

describe('registerIsland + mountOrditoIslands', () => {
  it('mounts when the marker element itself is the scan root', async () => {
    // The React host passes the marker element itself (containerRef.current
    // IS the data-ordito-island div). Core's mountIslands scans descendants
    // only, so the wrapper must not require a separate container (ordito#135).
    const calls = { mounts: 0, teardowns: 0 };
    registerIsland('stub', async () => makeStubView(calls));
    const marker = document.createElement('div');
    marker.setAttribute('data-ordito-island', 'stub');
    document.body.append(marker);

    const dispose = mountOrditoIslands(marker);
    disposers.push(dispose);

    await waitFor(() => expect(marker.textContent).toBe('stub-view'));
    expect(isIslandMounted(marker)).toBe(true);
  });

  it('mounts a lazily loaded view and tears it down on dispose', async () => {
    const calls = { mounts: 0, teardowns: 0 };
    registerIsland('stub', async () => makeStubView(calls));
    const { container, marker } = makeHost('stub');

    const dispose = mountOrditoIslands(container);
    disposers.push(dispose);

    await waitFor(() => expect(marker.textContent).toBe('stub-view'));
    expect(isIslandMounted(marker)).toBe(true);

    dispose();
    expect(marker.textContent).toBe('');
    expect(isIslandMounted(marker)).toBe(false);
    expect(calls).toEqual({ mounts: 1, teardowns: 1 });
  });

  it('loads the view module through the dynamic import before rendering', async () => {
    let resolveLoad!: (mountView: IslandViewMount) => void;
    const calls = { mounts: 0, teardowns: 0 };
    registerIsland(
      'stub',
      () =>
        new Promise<IslandViewMount>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const { container, marker } = makeHost('stub');

    const dispose = mountOrditoIslands(container);
    disposers.push(dispose);

    await Promise.resolve();
    expect(calls.mounts).toBe(0);

    resolveLoad(makeStubView(calls));
    await waitFor(() => expect(marker.textContent).toBe('stub-view'));
  });

  it('never renders when the island unmounts before the import resolves', async () => {
    let resolveLoad!: (mountView: IslandViewMount) => void;
    const calls = { mounts: 0, teardowns: 0 };
    registerIsland(
      'stub',
      () =>
        new Promise<IslandViewMount>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const { container, marker } = makeHost('stub');

    const dispose = mountOrditoIslands(container);
    dispose();

    resolveLoad(makeStubView(calls));
    await Promise.resolve();
    await Promise.resolve();

    expect(calls.mounts).toBe(0);
    expect(marker.textContent).toBe('');
  });

  it('is idempotent: a second scan mounts nothing and disposes nothing', async () => {
    const load = vi.fn(async () => makeStubView({ mounts: 0, teardowns: 0 }));
    registerIsland('stub', load);
    const { container, marker } = makeHost('stub');

    const first = mountOrditoIslands(container);
    disposers.push(first);
    const second = mountOrditoIslands(container);
    disposers.push(second);

    await waitFor(() => expect(marker.textContent).toBe('stub-view'));
    expect(load).toHaveBeenCalledTimes(1);

    // The second scan mounted nothing, so its disposer is a no-op...
    second();
    expect(marker.textContent).toBe('stub-view');

    // ...while the first scan still owns the teardown.
    first();
    expect(marker.textContent).toBe('');
  });

  it('injects the ui-components stylesheet once', async () => {
    registerIsland('stub', async () => makeStubView({ mounts: 0, teardowns: 0 }));
    const { container } = makeHost('stub');

    const dispose = mountOrditoIslands(container);
    disposers.push(dispose);

    expect(document.getElementById(UI_STYLE_ID)).not.toBeNull();
    expect(document.querySelectorAll(`#${UI_STYLE_ID}`)).toHaveLength(1);
  });
});
