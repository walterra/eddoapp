import { listResourceKeys, resource } from '@orditojs/core';
import { describe, expect, it } from 'vitest';

import { resetOrditoCaches } from './cache_reset';

describe('resetOrditoCaches', () => {
  it('clears cached resources from the registry', async () => {
    const source = resource(async () => 42, { key: 'cache-reset:test' });
    await source.refresh();
    expect(listResourceKeys()).toContain(source.key);

    resetOrditoCaches();

    expect(listResourceKeys()).not.toContain(source.key);
  });
});
