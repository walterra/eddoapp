import { createEnv, createUserRegistry } from '@eddo/core-server';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { googleConfig } from './connection_runtime';
import { downloadGoogleArchive, previewArchive } from './export_archive';
import { createYoutubeGoogleClient } from './google_client';
import { YoutubeImportError } from './import_types';
import { createTokenCipher } from './token_cipher';

type ArchiveClient = ReturnType<ReturnType<typeof createYoutubeGoogleClient>['archives']>;
const validJobId = (value: string): boolean => /^[\w-]{1,256}$/.test(value);

async function startExport(
  client: ArchiveClient,
  directory: string,
  startTime?: string,
): Promise<void> {
  // Reserve the directory before calling Google. Do not retry an ambiguous initiation.
  await mkdir(directory, { mode: 0o700 });
  const { data } = await client.portabilityArchive.initiate(
    { requestBody: { resources: ['myactivity.youtube'], startTime } },
    { retry: false, timeout: 30_000 },
  );
  if (!data.archiveJobId || !validJobId(data.archiveJobId)) {
    throw new YoutubeImportError('Google did not return a valid job ID');
  }
  const partial = join(directory, 'job.tmp');
  await writeFile(partial, data.archiveJobId, { mode: 0o600, flag: 'wx' });
  await rename(partial, join(directory, 'job'));
  console.log(JSON.stringify({ status: 'requested', next: 'rerun with --resume' }));
}

async function resumeExport(client: ArchiveClient, directory: string): Promise<void> {
  const job = await readFile(join(directory, 'job'), 'utf8');
  if (!validJobId(job)) throw new YoutubeImportError('Invalid saved Google job ID');
  const { data } = await client.archiveJobs.getPortabilityArchiveState(
    { name: `archiveJobs/${job}/portabilityArchiveState` },
    { timeout: 30_000 },
  );
  if (data.state === 'IN_PROGRESS') {
    console.log(JSON.stringify({ status: 'pending', next: 'rerun with --resume later' }));
    return;
  }
  if (data.state !== 'COMPLETE') throw new YoutubeImportError('Google export did not complete');
  const urls = data.urls ?? [];
  if (!urls.length || urls.length > 8)
    throw new YoutubeImportError('Unsupported archive part count');
  for (const [index, url] of urls.entries()) {
    const path = join(directory, `archive-${index + 1}.zip`);
    await downloadGoogleArchive(url, path);
    console.log(
      JSON.stringify({
        status: 'preview',
        part: index + 1,
        exportTime: data.exportTime,
        ...(await previewArchive(path)),
      }),
    );
  }
}

async function authorizedClient(username: string): Promise<ArchiveClient> {
  const env = createEnv();
  const config = googleConfig(env);
  if (!config || !env.YOUTUBE_TOKEN_ENCRYPTION_KEY) {
    throw new YoutubeImportError('YouTube OAuth is not configured');
  }
  const user = await createUserRegistry(env.COUCHDB_URL, env).findByUsername(username);
  if (!user || user.status !== 'active')
    throw new YoutubeImportError('Active Eddo account required');
  const grant = user.youtubeHistoryOAuth;
  if (!grant || (grant.consentExpiresAt && Date.parse(grant.consentExpiresAt) <= Date.now())) {
    throw new YoutubeImportError('Connect or renew Google access in Eddo Preferences');
  }
  const token = createTokenCipher(env.YOUTUBE_TOKEN_ENCRYPTION_KEY).decrypt(
    grant.encryptedRefreshToken,
    user._id,
  );
  return createYoutubeGoogleClient(config).archives(token);
}

function parseStartTime(value: string | undefined, starting: boolean): string | undefined {
  if (value === undefined) return;
  if (!starting) throw new YoutubeImportError('--start-time requires --start');
  const timestamp = Date.parse(value);
  const canonical = value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z');
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== canonical) {
    throw new YoutubeImportError('Use a UTC start time such as 2026-11-19T00:00:00Z');
  }
  return new Date(timestamp).toISOString();
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      username: { type: 'string' },
      directory: { type: 'string' },
      start: { type: 'boolean' },
      resume: { type: 'boolean' },
      preview: { type: 'string' },
      'start-time': { type: 'string' },
    },
  });
  const startTime = parseStartTime(values['start-time'], values.start === true);
  if (values.preview !== undefined) {
    if (values.username || values.directory || values.start || values.resume) {
      throw new YoutubeImportError('Use --preview <zip> without export options');
    }
    console.log(JSON.stringify({ status: 'preview', ...(await previewArchive(values.preview)) }));
    return;
  }
  if (!values.username || !values.directory || Boolean(values.start) === Boolean(values.resume)) {
    throw new YoutubeImportError(
      'Use --username <name> --directory <private path> (--start | --resume)',
    );
  }
  const client = await authorizedClient(values.username);
  if (values.start) await startExport(client, values.directory, startTime);
  else await resumeExport(client, values.directory);
}

void main().catch((error: unknown) => {
  console.error(
    `error: ${error instanceof YoutubeImportError ? error.message : 'Export failed; check job state, authorization, and local storage. Raw errors are withheld.'}`,
  );
  process.exitCode = 1;
});
