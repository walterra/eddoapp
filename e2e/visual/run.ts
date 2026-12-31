#!/usr/bin/env tsx
/**
 * CI-only visual regression entry point. Run after Playwright has written
 * e2e/.visual/current; never run this as a local baseline writer.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compareVisualRegression, updateVisualBaseline } from './compare';
import { generateContactSheets } from './contact_sheet';
import { generateHtmlComparisonReport } from './html_report';
import { isBaselineUpdateMode, isVisualRegressionEnabled, visualOutputDir } from './paths';
import type { VisualManifest, VisualReport, VisualTestRun } from './types';

async function collectManifest(): Promise<VisualManifest> {
  const runsDirectory = path.join(visualOutputDir, 'runs');
  let files: string[] = [];
  try {
    files = await readdir(runsDirectory);
  } catch {
    files = [];
  }
  const tests = await Promise.all(
    files
      .filter((file) => file.endsWith('.json'))
      .sort()
      .map(
        async (file) =>
          JSON.parse(await readFile(path.join(runsDirectory, file), 'utf8')) as VisualTestRun,
      ),
  );
  const manifest: VisualManifest = { version: 1, tests };
  await mkdir(visualOutputDir, { recursive: true });
  await writeFile(path.join(visualOutputDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

async function compareAndWriteHtmlReport(manifest: VisualManifest): Promise<VisualReport> {
  const report = await compareVisualRegression(manifest);
  await generateHtmlComparisonReport(report);
  return report;
}

function exitCodeForReport(report: VisualReport, mode: VisualReport['mode']): number {
  const failed =
    report.summary.different +
    report.summary.missingBaseline +
    report.summary.removedTests +
    report.summary.failedTests +
    report.summary.noScreens;
  if (mode === 'update' && (report.summary.failedTests > 0 || report.summary.noScreens > 0)) {
    return 1;
  }
  return failed > 0 ? 1 : 0;
}

export async function runVisualRegression(requestedMode?: 'compare' | 'update'): Promise<number> {
  if (!isVisualRegressionEnabled()) return 0;

  const mode = requestedMode ?? (isBaselineUpdateMode() ? 'update' : 'compare');
  if (mode === 'update' && process.env.CI !== 'true') {
    throw new Error('Baseline updates are restricted to CI');
  }

  const manifest = await collectManifest();
  await generateContactSheets(manifest);
  const report =
    mode === 'update'
      ? await updateVisualBaseline(manifest)
      : await compareAndWriteHtmlReport(manifest);

  return exitCodeForReport(report, mode);
}

const cliMode = process.argv.includes('--mode')
  ? (process.argv[process.argv.indexOf('--mode') + 1] as 'compare' | 'update')
  : undefined;
const isCli =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isCli) {
  runVisualRegression(cliMode)
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: Error) => {
      console.error(`Visual regression failed: ${error.message}`);
      process.exitCode = 1;
    });
}
