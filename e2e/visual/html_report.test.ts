import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { afterEach, describe, expect, it } from 'vitest';
import { generateHtmlComparisonReport } from './html_report';
import type { VisualReport, VisualTestResult } from './types';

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
  const directory = await mkdtemp(path.join(tmpdir(), 'eddo-html-report-'));
  temporaryDirectories.push(directory);
  return directory;
}

async function writePng(filePath: string, buffer: Buffer): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, buffer);
}

function reportFor(test: VisualTestResult): VisualReport {
  return {
    version: 1,
    mode: 'compare',
    summary: {
      passed: test.status === 'passed' ? 1 : 0,
      different: test.status === 'different' ? 1 : 0,
      missingBaseline: test.status === 'missing-baseline' ? 1 : 0,
      removedTests: 0,
      failedTests: 0,
      noScreens: 0,
    },
    tests: [test],
  };
}

describe('HTML visual comparison report', () => {
  it('stages images and renders side-by-side, overlay, and diff views', async () => {
    const root = await temporaryDirectory();
    const outputDirectory = path.join(root, 'e2e/.visual/current');
    const baselineDirectory = path.join(root, 'e2e/visual/baseline');
    const test: VisualTestResult = {
      testId: 'test-one',
      file: 'e2e/ui/auth.spec.ts',
      title: '<unsafe & "title">',
      status: 'different',
      differentPixels: 1,
      totalPixels: 2,
      percentDifferent: 50,
      baseline: 'e2e/visual/baseline/sheets/test-one.png',
      current: 'e2e/.visual/current/sheets/test-one.png',
      diff: 'e2e/.visual/current/diffs/test-one.png',
    };
    const buffer = png(2, 1, [10, 20, 30, 255]);
    await Promise.all([
      writePng(path.join(root, test.baseline as string), buffer),
      writePng(path.join(root, test.current as string), buffer),
      writePng(path.join(root, test.diff as string), buffer),
    ]);

    const outputPath = await generateHtmlComparisonReport(reportFor(test), {
      cwd: root,
      outputDirectory,
      baselineDirectory,
    });
    const html = await readFile(outputPath, 'utf8');

    expect(html).toContain('data-view-button="side"');
    expect(html).toContain('data-view-button="overlay"');
    expect(html).toContain('data-view-button="diff"');
    expect(html).toContain('data-overlay-slider');
    expect(html).toContain('report-images/baseline-test-one.png');
    expect(html).toContain('report-images/current-test-one.png');
    expect(html).toContain('report-images/diff-test-one.png');
    expect(html).toContain('aspect-ratio:2 / 1');
    expect(html).toContain('&lt;unsafe &amp; &quot;title&quot;&gt;');
    expect(html).not.toContain('<unsafe');
    await expect(
      readFile(path.join(outputDirectory, 'report-images', 'baseline-test-one.png')),
    ).resolves.toEqual(buffer);
  });

  it('renders placeholders when images are missing', async () => {
    const root = await temporaryDirectory();
    const test: VisualTestResult = {
      testId: 'missing-test',
      file: 'e2e/ui/auth.spec.ts',
      title: 'Missing images',
      status: 'missing-baseline',
      message: 'No committed contact sheet exists',
    };

    const outputPath = await generateHtmlComparisonReport(reportFor(test), {
      cwd: root,
      outputDirectory: path.join(root, 'output'),
      baselineDirectory: path.join(root, 'baseline'),
    });
    const html = await readFile(outputPath, 'utf8');

    expect(html).toContain('Baseline: Missing images image unavailable');
    expect(html).toContain('Both images are required for the overlay');
    expect(html).toContain('Pixel diff: Missing images image unavailable');
    expect(html).toContain('No committed contact sheet exists');
  });

  it('uses conventional sheet paths when report paths are absent', async () => {
    const root = await temporaryDirectory();
    const outputDirectory = path.join(root, 'output');
    const baselineDirectory = path.join(root, 'baseline');
    const test: VisualTestResult = {
      testId: 'fallback-test',
      file: 'e2e/ui/auth.spec.ts',
      title: 'Fallback paths',
      status: 'passed',
    };
    const buffer = png(1, 1, [0, 0, 0, 255]);
    await Promise.all([
      writePng(path.join(baselineDirectory, 'sheets', 'fallback-test.png'), buffer),
      writePng(path.join(outputDirectory, 'sheets', 'fallback-test.png'), buffer),
      writePng(path.join(outputDirectory, 'diffs', 'fallback-test.png'), buffer),
    ]);

    const outputPath = await generateHtmlComparisonReport(reportFor(test), {
      cwd: root,
      outputDirectory,
      baselineDirectory,
    });
    const html = await readFile(outputPath, 'utf8');

    expect(html).toContain('report-images/baseline-fallback-test.png');
    expect(html).toContain('report-images/current-fallback-test.png');
    expect(html).toContain('report-images/diff-fallback-test.png');
  });
});
