import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { afterEach, describe, expect, it } from 'vitest';
import { comparePng, latestRuns } from './compare';
import type { VisualTestRun } from './types';

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function png(width: number, height: number, pixel: [number, number, number, number]): Buffer {
  const image = new PNG({ width, height });
  for (let index = 0; index < image.data.length; index += 4) {
    image.data[index] = pixel[0];
    image.data[index + 1] = pixel[1];
    image.data[index + 2] = pixel[2];
    image.data[index + 3] = pixel[3];
  }
  return PNG.sync.write(image);
}

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'eddo-visual-'));
  temporaryDirectories.push(directory);
  return directory;
}

describe('visual pixel comparison', () => {
  it('accepts identical images', async () => {
    const directory = await temporaryDirectory();
    const baseline = path.join(directory, 'baseline.png');
    const current = path.join(directory, 'current.png');
    const diff = path.join(directory, 'diff.png');
    const buffer = png(2, 2, [10, 20, 30, 255]);
    await writeFile(baseline, buffer);
    await writeFile(current, buffer);

    await expect(comparePng(baseline, current, diff)).resolves.toMatchObject({
      differentPixels: 0,
      totalPixels: 4,
    });
  });

  it('reports every changed pixel', async () => {
    const directory = await temporaryDirectory();
    const baseline = path.join(directory, 'baseline.png');
    const current = path.join(directory, 'current.png');
    const diff = path.join(directory, 'diff.png');
    await writeFile(baseline, png(2, 1, [0, 0, 0, 255]));
    const changed = PNG.sync.read(png(2, 1, [0, 0, 0, 255]));
    changed.data[4] = 255;
    changed.data[5] = 255;
    changed.data[6] = 255;
    await writeFile(current, PNG.sync.write(changed));

    await expect(comparePng(baseline, current, diff)).resolves.toMatchObject({
      differentPixels: 1,
      totalPixels: 2,
    });
  });
});

describe('latest visual runs', () => {
  it('selects the final retry for each test', () => {
    const run = (retry: number, status: string): VisualTestRun => ({
      testId: 'test-one',
      file: 'e2e/ui/auth.spec.ts',
      title: 'test one',
      project: 'chromium',
      retry,
      status,
      screens: [{ name: 'final', path: 'screen.png' }],
    });
    const manifest = { version: 1 as const, tests: [run(0, 'failed'), run(1, 'passed')] };
    expect(latestRuns(manifest)).toHaveLength(1);
    expect(latestRuns(manifest)[0]).toMatchObject({ retry: 1, status: 'passed' });
  });
});
