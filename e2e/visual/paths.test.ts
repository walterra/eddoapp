import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeTestId, repoRoot, slugify } from './paths';

describe('visual regression test identity', () => {
  it('slugifies unstable characters', () => {
    expect(slugify('  Hello, World!  ')).toBe('hello-world');
  });

  it('is stable for the same test and changes with the title', () => {
    const file = path.join(repoRoot, 'e2e/ui/auth.spec.ts');
    const first = makeTestId(file, 'logs in', 'chromium');
    expect(makeTestId(file, 'logs in', 'chromium')).toBe(first);
    expect(makeTestId(file, 'logs out', 'chromium')).not.toBe(first);
  });
});
