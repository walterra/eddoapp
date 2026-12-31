import { createHash } from 'node:crypto';
import path from 'node:path';

export const repoRoot = path.resolve(import.meta.dirname, '../..');
export const visualOutputDir = path.join(repoRoot, 'e2e', '.visual', 'current');
export const visualBaselineDir = path.join(repoRoot, 'e2e', 'visual', 'baseline');

/** Visual capture is deliberately restricted to CI runners. */
export function isVisualRegressionEnabled(): boolean {
  return process.env.CI === 'true' && process.env.E2E_VISUAL_REGRESSION !== 'false';
}

export function isBaselineUpdateMode(): boolean {
  return process.env.E2E_VISUAL_BASELINE === 'update';
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

/** Stable identity across retries, workers, and checkouts. */
export function makeTestId(file: string, title: string, project: string): string {
  const relativeFile = path.relative(repoRoot, path.resolve(file)).split(path.sep).join('/');
  const hash = createHash('sha1')
    .update(`${relativeFile}\0${title}\0${project}`)
    .digest('hex')
    .slice(0, 8);
  return `${slugify(`${relativeFile}-${title}-${project}`)}-${hash}`;
}

export function relativeToVisualOutput(filePath: string): string {
  return path.relative(visualOutputDir, filePath).split(path.sep).join('/');
}
