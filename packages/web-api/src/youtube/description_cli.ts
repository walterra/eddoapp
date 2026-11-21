import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { ENRICHMENT_VERSION, parseDescriptionCapture } from './description_enrichment';
import {
  checkpointDescriptionCapture,
  runDescriptionJob,
  type DescriptionTarget,
  type YoutubeDescriptionJob,
} from './description_job';
import {
  createDescriptionRuntime,
  descriptionJobSummary,
  type DescriptionRuntime,
} from './description_runtime';
import { planYoutubeImport } from './import_plan';
import { YoutubeImportError } from './import_types';
import { readYoutubeTakeoutZip } from './takeout_zip';

interface EnrichmentArguments {
  archive: string;
  username: string;
  ownerChannel: string;
  month: string;
  timezone: string;
  pilotDirectory?: string;
  pilotTokens: number;
  pilotRequests: number;
  apply: boolean;
}

/** Validates already-spent pilot accounting without increasing the approved budget. */
function validatePilot(tokens: number, requests: number): void {
  if (
    !Number.isSafeInteger(tokens) ||
    tokens < 0 ||
    tokens > 200_000 ||
    !Number.isSafeInteger(requests) ||
    requests < 0
  ) {
    throw new YoutubeImportError('Invalid pilot accounting');
  }
}

/** Requires explicit account/month selection and a bounded lifetime token budget. */
function argumentsFromCommand(): EnrichmentArguments {
  const { values } = parseArgs({
    options: {
      archive: { type: 'string' },
      username: { type: 'string' },
      'owner-channel': { type: 'string' },
      month: { type: 'string' },
      timezone: { type: 'string', default: 'Europe/Vienna' },
      'pilot-directory': { type: 'string' },
      'pilot-tokens': { type: 'string', default: '0' },
      'pilot-requests': { type: 'string', default: '0' },
      apply: { type: 'boolean' },
    },
  });
  if (
    !values.archive ||
    !values.username ||
    !values['owner-channel'] ||
    !values.month ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(values.month)
  )
    throw new YoutubeImportError(
      'Use --archive <zip> --username <Eddo user> --owner-channel <channel> --month YYYY-MM [--apply]',
    );
  const pilotTokens = Number(values['pilot-tokens']);
  const pilotRequests = Number(values['pilot-requests']);
  validatePilot(pilotTokens, pilotRequests);
  return {
    archive: values.archive,
    username: values.username,
    ownerChannel: values['owner-channel'],
    month: values.month,
    timezone: values.timezone,
    pilotDirectory: values['pilot-directory'],
    pilotTokens,
    pilotRequests,
    apply: values.apply ?? false,
  };
}

/** Selects by any watch event in the requested local calendar month, not the todo's first due date. */
async function selectJob(
  args: EnrichmentArguments,
  runtime: DescriptionRuntime,
): Promise<YoutubeDescriptionJob> {
  const source = await readYoutubeTakeoutZip(args.archive, args.ownerChannel);
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone: args.timezone,
    year: 'numeric',
    month: '2-digit',
  });
  const ids = new Set(
    source.events
      .filter((event) => format.format(new Date(event.watchedAt)) === args.month)
      .map((event) => event.videoId),
  );
  const plan = planYoutubeImport(source, []);
  const selected = plan.todos.filter((todo) => ids.has(String(todo.metadata?.['youtube:videoId'])));
  const todos = await runtime.getTodos(selected.map((todo) => todo._id));
  const targets: DescriptionTarget[] = todos.map((todo) => {
    const videoId = todo.metadata?.['youtube:videoId'];
    const sources = todo.metadata?.['youtube:sourceCaptureIds'];
    if (
      typeof videoId !== 'string' ||
      !ids.has(videoId) ||
      !Array.isArray(sources) ||
      !sources.includes(source.source._id)
    )
      throw new YoutubeImportError('Todo source identity mismatch');
    return { todoId: todo._id, videoId };
  });
  const hash = createHash('sha256')
    .update(`${args.timezone}\n${source.source._id}\n${ENRICHMENT_VERSION}`)
    .digest('hex')
    .slice(0, 24);
  return {
    _id: `youtube-description-job:${args.month}:${hash}`,
    version: 'youtube_description_job_alpha1',
    month: args.month,
    timezone: args.timezone,
    sourceId: source.source._id,
    targets,
    tokenBudget: 200_000,
    accountedTokens: args.pilotTokens,
    reportedTokens: args.pilotTokens,
    requestCount: args.pilotRequests,
    state: 'running',
    results: {},
  };
}

/** Reuses already-paid pilot captures without contacting Jina again. */
async function seedPilot(
  args: EnrichmentArguments,
  job: YoutubeDescriptionJob,
  runtime: DescriptionRuntime,
): Promise<void> {
  if (!args.pilotDirectory) return;
  for (const target of job.targets) {
    if (job.results[target.videoId]) continue;
    const path = join(args.pilotDirectory, `${target.videoId}.json`);
    let info;
    try {
      info = await stat(path);
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')
        continue;
      throw error;
    }
    if (info.size > 500_000) throw new YoutubeImportError('Pilot response exceeds size limit');
    const input: unknown = JSON.parse(await readFile(path, 'utf8'));
    const capture = parseDescriptionCapture(input, target.videoId, info.mtime.toISOString(), {
      targetSelector: 'ytd-watch-metadata #description',
    });
    await checkpointDescriptionCapture(job, target, capture, runtime.deps);
  }
}

/** Runs optional metadata enrichment without transcripts or model generation. */
async function main(): Promise<void> {
  const args = argumentsFromCommand();
  const key = process.env.JINA_API_KEY;
  if (!key) throw new YoutubeImportError('JINA_API_KEY is required');
  const runtime = await createDescriptionRuntime(args.username, key);
  const proposed = await selectJob(args, runtime);
  if (!args.apply) {
    const preview = (await runtime.getJob(proposed._id)) ?? proposed;
    console.log(
      JSON.stringify({ ...descriptionJobSummary(preview), status: 'dry-run', requestsStarted: 0 }),
    );
    return;
  }
  const lock = await runtime.acquire();
  runtime.setLock(lock);
  try {
    const job = (await runtime.getJob(proposed._id)) ?? proposed;
    if (job.sourceId !== proposed.sourceId || job.tokenBudget !== 200_000)
      throw new YoutubeImportError('Stored job identity/budget mismatch');
    await runtime.deps.saveJob(job);
    await seedPilot(args, job, runtime);
    await runDescriptionJob(job, runtime.deps);
    console.log(
      JSON.stringify({ ...descriptionJobSummary(job), status: job.state, jobId: job._id }),
    );
  } finally {
    await lock.release();
  }
}

void main().catch((error: unknown) => {
  console.error(
    `error: ${error instanceof YoutubeImportError ? error.message : 'Enrichment stopped; raw errors and credentials withheld. Resume through the persisted job after inspection.'}`,
  );
  process.exitCode = 1;
});
