import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { visualBaselineDir, visualOutputDir } from './paths';
import type { VisualManifest, VisualReport, VisualTestResult, VisualTestRun } from './types';

const EMPTY_SUMMARY = {
  passed: 0,
  different: 0,
  missingBaseline: 0,
  removedTests: 0,
  failedTests: 0,
  noScreens: 0,
};

function isPassed(run: VisualTestRun): boolean {
  return run.status === 'passed' && run.screens.length > 0;
}

/** Uses the final attempt for each test; failed attempts remain in artifacts. */
export function latestRuns(manifest: VisualManifest): VisualTestRun[] {
  const byTest = new Map<string, VisualTestRun[]>();
  for (const run of manifest.tests) {
    const runs = byTest.get(run.testId) ?? [];
    runs.push(run);
    byTest.set(run.testId, runs);
  }
  return [...byTest.values()].map(
    (runs) => runs.sort((left, right) => left.retry - right.retry).at(-1) as VisualTestRun,
  );
}

function resultFor(
  run: VisualTestRun,
  status: VisualTestResult['status'],
  message?: string,
): VisualTestResult {
  return {
    testId: run.testId,
    file: run.file,
    title: run.title,
    status,
    ...(message ? { message } : {}),
  };
}

async function readPng(filePath: string): Promise<PNG> {
  return PNG.sync.read(await readFile(filePath));
}

export async function comparePng(
  baselinePath: string,
  currentPath: string,
  diffPath: string,
): Promise<Pick<VisualTestResult, 'differentPixels' | 'totalPixels' | 'percentDifferent'>> {
  const baseline = await readPng(baselinePath);
  const current = await readPng(currentPath);
  if (baseline.width !== current.width || baseline.height !== current.height) {
    const width = Math.max(baseline.width, current.width);
    const height = Math.max(baseline.height, current.height);
    const diff = new PNG({ width, height });
    for (let index = 0; index < diff.data.length; index += 4) {
      diff.data[index] = 255;
      diff.data[index + 1] = 0;
      diff.data[index + 2] = 0;
      diff.data[index + 3] = 255;
    }
    await mkdir(path.dirname(diffPath), { recursive: true });
    await writeFile(diffPath, PNG.sync.write(diff));
    return {
      differentPixels: width * height,
      totalPixels: width * height,
      percentDifferent: 100,
    };
  }

  const diff = new PNG({ width: current.width, height: current.height });
  const differentPixels = pixelmatch(
    current.data,
    baseline.data,
    diff.data,
    current.width,
    current.height,
    { threshold: 0, includeAA: true, alpha: 1 },
  );
  await mkdir(path.dirname(diffPath), { recursive: true });
  await writeFile(diffPath, PNG.sync.write(diff));
  const totalPixels = current.width * current.height;
  return {
    differentPixels,
    totalPixels,
    percentDifferent: (differentPixels / totalPixels) * 100,
  };
}

function emptyReport(mode: VisualReport['mode']): VisualReport {
  return { version: 1, mode, summary: { ...EMPTY_SUMMARY }, tests: [] };
}

function increment(summary: VisualReport['summary'], status: VisualTestResult['status']): void {
  if (status === 'passed') summary.passed += 1;
  if (status === 'different') summary.different += 1;
  if (status === 'missing-baseline') summary.missingBaseline += 1;
  if (status === 'removed-test') summary.removedTests += 1;
  if (status === 'test-failed') summary.failedTests += 1;
  if (status === 'no-screens') summary.noScreens += 1;
}

async function writeReport(report: VisualReport): Promise<void> {
  await mkdir(visualOutputDir, { recursive: true });
  await writeFile(path.join(visualOutputDir, 'report.json'), JSON.stringify(report, null, 2));
  const lines = [
    `# Visual regression ${report.mode}`,
    '',
    `| Passed | Different | Missing baseline | Removed tests | Failed tests | No screens |`,
    `| --- | --- | --- | --- | --- | --- |`,
    `| ${report.summary.passed} | ${report.summary.different} | ${report.summary.missingBaseline} | ${report.summary.removedTests} | ${report.summary.failedTests} | ${report.summary.noScreens} |`,
    '',
  ];
  for (const test of report.tests.filter((item) => item.status !== 'passed')) {
    lines.push(
      `- **${test.status}** — ${test.file}: ${test.title}${test.message ? ` (${test.message})` : ''}`,
    );
  }
  await writeFile(path.join(visualOutputDir, 'report.md'), lines.join('\n'));
}

export async function compareVisualRegression(manifest: VisualManifest): Promise<VisualReport> {
  const report = emptyReport('compare');
  const currentRuns = latestRuns(manifest);
  const currentIds = new Set(currentRuns.map((run) => run.testId));
  let baseline: VisualManifest = { version: 1, tests: [] };
  try {
    baseline = JSON.parse(
      await readFile(path.join(visualBaselineDir, 'manifest.json'), 'utf8'),
    ) as VisualManifest;
  } catch {
    // Missing baselines are reported per test below.
  }
  const baselineById = new Map(baseline.tests.map((run) => [run.testId, run]));

  for (const run of currentRuns) {
    if (run.status !== 'passed') {
      const result = resultFor(run, 'test-failed');
      report.tests.push(result);
      increment(report.summary, result.status);
      continue;
    }
    if (run.screens.length === 0) {
      const result = resultFor(run, 'no-screens', 'The test did not navigate to a screen');
      report.tests.push(result);
      increment(report.summary, result.status);
      continue;
    }

    const baselineRun = baselineById.get(run.testId);
    const currentSheet = path.join(visualOutputDir, 'sheets', `${run.testId}.png`);
    if (!baselineRun) {
      const result = resultFor(run, 'missing-baseline', 'No committed contact sheet exists');
      report.tests.push(result);
      increment(report.summary, result.status);
      continue;
    }

    const baselineSheet = path.join(visualBaselineDir, 'sheets', `${run.testId}.png`);
    const diffSheet = path.join(visualOutputDir, 'diffs', `${run.testId}.png`);
    try {
      const comparison = await comparePng(baselineSheet, currentSheet, diffSheet);
      const status = comparison.differentPixels === 0 ? 'passed' : 'different';
      const result: VisualTestResult = {
        ...resultFor(run, status),
        ...comparison,
        baseline: path.relative(process.cwd(), baselineSheet),
        current: path.relative(process.cwd(), currentSheet),
        diff: path.relative(process.cwd(), diffSheet),
      };
      report.tests.push(result);
      increment(report.summary, status);
    } catch (error) {
      const result = resultFor(
        run,
        'missing-baseline',
        error instanceof Error ? error.message : String(error),
      );
      report.tests.push(result);
      increment(report.summary, result.status);
    }
  }

  for (const baselineRun of baseline.tests) {
    if (currentIds.has(baselineRun.testId)) continue;
    const result: VisualTestResult = {
      testId: baselineRun.testId,
      file: baselineRun.file,
      title: baselineRun.title,
      status: 'removed-test',
      message: 'The test is present in the baseline but not in this run',
    };
    report.tests.push(result);
    increment(report.summary, result.status);
  }

  await writeReport(report);
  return report;
}

export async function updateVisualBaseline(manifest: VisualManifest): Promise<VisualReport> {
  const report = emptyReport('update');
  const runs = latestRuns(manifest);
  const incomplete = runs.filter((run) => !isPassed(run));
  if (incomplete.length > 0) {
    throw new Error(
      `Refusing to update baselines with ${incomplete.length} failed or screenless test(s): ${incomplete
        .map((run) => run.title)
        .join(', ')}`,
    );
  }
  if (runs.length === 0) throw new Error('Refusing to update baselines from an empty test run');

  await rm(path.join(visualBaselineDir, 'sheets'), { recursive: true, force: true });
  await mkdir(path.join(visualBaselineDir, 'sheets'), { recursive: true });
  for (const run of runs) {
    const source = path.join(visualOutputDir, 'sheets', `${run.testId}.png`);
    await cp(source, path.join(visualBaselineDir, 'sheets', `${run.testId}.png`));
    report.tests.push(resultFor(run, 'passed'));
    increment(report.summary, 'passed');
  }
  const baselineRuns = runs.map((run) => ({
    ...run,
    screens: run.screens.map((screen) => ({
      name: screen.name,
      path: `sheets/${run.testId}.png`,
    })),
  }));
  await writeFile(
    path.join(visualBaselineDir, 'manifest.json'),
    JSON.stringify({ version: 1, tests: baselineRuns }, null, 2),
  );
  await writeReport(report);
  return report;
}
