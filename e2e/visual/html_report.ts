import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import { renderHtmlReport } from './html_report_template';
import { visualBaselineDir, visualOutputDir } from './paths';
import type { VisualReport, VisualTestResult } from './types';

export interface HtmlImage {
  url: string;
  width: number;
  height: number;
}

export interface HtmlEntry {
  test: VisualTestResult;
  baseline?: HtmlImage;
  current?: HtmlImage;
  diff?: HtmlImage;
}

export interface HtmlReportOptions {
  cwd?: string;
  outputDirectory?: string;
  baselineDirectory?: string;
}

interface ResolvedHtmlReportOptions {
  cwd: string;
  outputDirectory: string;
  baselineDirectory: string;
}

type ImageKind = 'baseline' | 'current' | 'diff';

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
}

function imageFileName(kind: ImageKind, testId: string): string {
  const safeTestId = testId.replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${kind}-${safeTestId}.png`;
}

function sourcePath(
  test: VisualTestResult,
  kind: ImageKind,
  options: ResolvedHtmlReportOptions,
): string {
  const explicitPath = test[kind];
  if (explicitPath) return path.resolve(options.cwd, explicitPath);
  const directory =
    kind === 'baseline'
      ? path.join(options.baselineDirectory, 'sheets')
      : path.join(options.outputDirectory, kind === 'current' ? 'sheets' : 'diffs');
  return path.join(directory, `${test.testId}.png`);
}

async function stageImage(
  source: string,
  imageDirectory: string,
  fileName: string,
): Promise<HtmlImage | undefined> {
  let buffer: Buffer;
  try {
    buffer = await readFile(source);
  } catch (error) {
    if (isMissingFile(error)) return undefined;
    throw error;
  }
  const image = PNG.sync.read(buffer);
  await writeFile(path.join(imageDirectory, fileName), buffer);
  return {
    url: `report-images/${fileName}`,
    width: image.width,
    height: image.height,
  };
}

async function stageEntry(
  test: VisualTestResult,
  imageDirectory: string,
  options: ResolvedHtmlReportOptions,
): Promise<HtmlEntry> {
  const [baseline, current, diff] = await Promise.all(
    (['baseline', 'current', 'diff'] as const).map((kind) =>
      stageImage(sourcePath(test, kind, options), imageDirectory, imageFileName(kind, test.testId)),
    ),
  );
  return { test, baseline, current, diff };
}

/** Writes a portable HTML report and stages its images beside it. */
export async function generateHtmlComparisonReport(
  report: VisualReport,
  options: HtmlReportOptions = {},
): Promise<string> {
  const resolvedOptions = {
    cwd: options.cwd ?? process.cwd(),
    outputDirectory: options.outputDirectory ?? visualOutputDir,
    baselineDirectory: options.baselineDirectory ?? visualBaselineDir,
  };
  const imageDirectory = path.join(resolvedOptions.outputDirectory, 'report-images');
  await mkdir(imageDirectory, { recursive: true });
  const entries = await Promise.all(
    report.tests.map((test) => stageEntry(test, imageDirectory, resolvedOptions)),
  );
  const outputPath = path.join(resolvedOptions.outputDirectory, 'index.html');
  await writeFile(outputPath, renderHtmlReport(report, entries));
  return outputPath;
}
