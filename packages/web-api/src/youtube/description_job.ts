import type { TodoAlpha4 } from '@eddo/core-shared';

import {
  applyDescriptionCapture,
  ARCHIVE_DESCRIPTION,
  REQUEST_TOKEN_RESERVATION,
  type YoutubeDescriptionCapture,
} from './description_enrichment';
import { YoutubeReaderError } from './description_reader';

export interface DescriptionTarget {
  todoId: string;
  videoId: string;
}
export type DescriptionResultStatus =
  | 'requesting'
  | 'captured'
  | 'completed'
  | 'partial'
  | 'skipped-edited'
  | 'skipped-missing'
  | 'skipped-conflict'
  | 'unchanged'
  | 'failed';
export interface DescriptionResult {
  status: DescriptionResultStatus;
  captureId?: string;
  httpStatus?: number;
}
export interface YoutubeDescriptionJob {
  _id: string;
  _rev?: string;
  version: 'youtube_description_job_alpha1';
  month: string;
  timezone: string;
  sourceId: string;
  targets: DescriptionTarget[];
  tokenBudget: number;
  accountedTokens: number;
  reportedTokens: number;
  requestCount: number;
  state: 'running' | 'completed' | 'paused-budget' | 'paused-provider' | 'paused-quality';
  results: Record<string, DescriptionResult>;
}
export interface DescriptionJobDependencies {
  authorize(): Promise<void>;
  getTodo(id: string): Promise<TodoAlpha4 | null>;
  saveTodo(todo: TodoAlpha4): Promise<boolean>;
  saveJob(job: YoutubeDescriptionJob): Promise<void>;
  saveCapture(capture: YoutubeDescriptionCapture): Promise<void>;
  getCapture(id: string): Promise<YoutubeDescriptionCapture>;
  read(videoId: string): Promise<YoutubeDescriptionCapture>;
  pause(): Promise<void>;
  progress(job: YoutubeDescriptionJob): void;
}

/** Applies an archived capture only against the current todo description and revision. */
async function applyCaptured(
  job: YoutubeDescriptionJob,
  target: DescriptionTarget,
  capture: YoutubeDescriptionCapture,
  deps: DescriptionJobDependencies,
): Promise<void> {
  await deps.authorize();
  const current = await deps.getTodo(target.todoId);
  let result: DescriptionResult = { status: 'skipped-missing', captureId: capture._id };
  if (current) {
    const application = applyDescriptionCapture(current, capture);
    const saved = application.todo ? await deps.saveTodo(application.todo) : true;
    result = { status: saved ? application.status : 'skipped-conflict', captureId: capture._id };
  }
  job.results[target.videoId] = result;
  await deps.saveJob(job);
}

/** Archives extraction before recording an application checkpoint. */
export async function checkpointDescriptionCapture(
  job: YoutubeDescriptionJob,
  target: DescriptionTarget,
  capture: YoutubeDescriptionCapture,
  deps: DescriptionJobDependencies,
): Promise<void> {
  await deps.authorize();
  await deps.saveCapture(capture);
  job.results[target.videoId] = { status: 'captured', captureId: capture._id };
  await deps.saveJob(job);
  await applyCaptured(job, target, capture, deps);
}

/** Reserves the complete request budget durably before making a potentially billable call. */
async function fetchCapture(
  job: YoutubeDescriptionJob,
  target: DescriptionTarget,
  deps: DescriptionJobDependencies,
): Promise<boolean> {
  if (job.accountedTokens + REQUEST_TOKEN_RESERVATION > job.tokenBudget) {
    job.state = 'paused-budget';
    await deps.saveJob(job);
    return false;
  }
  await deps.authorize();
  job.accountedTokens += REQUEST_TOKEN_RESERVATION;
  job.requestCount++;
  job.results[target.videoId] = { status: 'requesting' };
  await deps.saveJob(job);
  let capture: YoutubeDescriptionCapture;
  try {
    capture = await deps.read(target.videoId);
  } catch (error) {
    const status = error instanceof YoutubeReaderError ? error.status : undefined;
    job.results[target.videoId] = { status: 'failed', httpStatus: status };
    if (status && [401, 402, 403, 429].includes(status)) job.state = 'paused-provider';
    await deps.saveJob(job);
    await deps.pause();
    return job.state === 'running';
  }
  job.reportedTokens += capture.reportedTokens ?? 0;
  job.accountedTokens += Math.max(0, (capture.reportedTokens ?? 0) - REQUEST_TOKEN_RESERVATION);
  await checkpointDescriptionCapture(job, target, capture, deps);
  await deps.pause();
  return true;
}

/** Describes a todo that cannot accept fresh imported publisher text. */
function skippedTodo(todo: TodoAlpha4 | null): DescriptionResult {
  if (!todo) return { status: 'skipped-missing' };
  const captureId = todo.metadata?.['youtube:enrichmentCaptureId'];
  return { status: typeof captureId === 'string' ? 'unchanged' : 'skipped-edited' };
}

/** Avoids repeat charges and skips edited descriptions before contacting the provider. */
async function processTarget(
  job: YoutubeDescriptionJob,
  target: DescriptionTarget,
  deps: DescriptionJobDependencies,
): Promise<boolean> {
  const result = job.results[target.videoId];
  if (result?.status === 'captured' && result.captureId) {
    await applyCaptured(job, target, await deps.getCapture(result.captureId), deps);
    return true;
  }
  if (result) return true;
  const todo = await deps.getTodo(target.todoId);
  if (!todo || todo.description !== ARCHIVE_DESCRIPTION) {
    job.results[target.videoId] = skippedTodo(todo);
    await deps.saveJob(job);
    return true;
  }
  return fetchCapture(job, target, deps);
}

/** Runs serial bounded requests; ambiguous in-flight attempts never retry automatically. */
export async function runDescriptionJob(
  job: YoutubeDescriptionJob,
  deps: DescriptionJobDependencies,
): Promise<void> {
  job.state = 'running';
  await deps.saveJob(job);
  let consecutiveFailures = 0;
  for (const target of job.targets) {
    await deps.authorize();
    if (!(await processTarget(job, target, deps))) return;
    consecutiveFailures =
      job.results[target.videoId]?.status === 'failed' ? consecutiveFailures + 1 : 0;
    deps.progress(job);
    if (consecutiveFailures >= 3) {
      job.state = 'paused-quality';
      await deps.saveJob(job);
      return;
    }
  }
  job.state = 'completed';
  await deps.saveJob(job);
}
