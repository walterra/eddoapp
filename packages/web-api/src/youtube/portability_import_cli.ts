import { createEnv, createUserRegistry, getUserDatabaseName } from '@eddo/core-server';
import nano from 'nano';
import { parseArgs } from 'node:util';

import { readPortabilityActivity } from './export_archive';
import { YoutubeImportError, type YoutubeEventDocument } from './import_types';
import { readPortabilityWatches, wholeSecondEventId } from './portability_import_preview';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { archive: { type: 'string' }, username: { type: 'string' } },
  });
  if (!values.archive || !values.username) {
    throw new YoutubeImportError('Use --archive <Google activity ZIP> --username <Eddo username>');
  }
  const env = createEnv();
  const user = await createUserRegistry(env.COUCHDB_URL, env).findByUsername(values.username);
  if (
    !user ||
    user.status !== 'active' ||
    user.database_name !== getUserDatabaseName(env, user.username)
  ) {
    throw new YoutubeImportError('Active Eddo account with matching database required');
  }
  const watches = readPortabilityWatches(await readPortabilityActivity(values.archive));
  const db = nano(env.COUCHDB_URL).db.use<YoutubeEventDocument>(user.database_name);
  const matched = await findExistingEvents(db, watches);
  reportPreview(user.username, watches, matched);
}

type PreviewWatches = ReturnType<typeof readPortabilityWatches>;

async function findExistingEvents(
  db: nano.DocumentScope<YoutubeEventDocument>,
  watches: PreviewWatches,
): Promise<Set<string>> {
  const matched = new Set<string>();
  for (let offset = 0; offset < watches.length; offset += 200) {
    const batch = watches.slice(offset, offset + 200);
    const keys = [...new Set(batch.flatMap((event) => [event.eventId, wholeSecondEventId(event)]))];
    const result = await db.fetch({ keys });
    for (const row of result.rows) {
      if ('doc' in row && row.doc?.version === 'youtube_watch_event_alpha1')
        matched.add(row.doc._id);
    }
  }
  return matched;
}

function reportPreview(username: string, watches: PreviewWatches, matched: Set<string>): void {
  const exact = watches.filter((event) => matched.has(event.eventId));
  const sameSecond = watches.filter(
    (event) => !matched.has(event.eventId) && matched.has(wholeSecondEventId(event)),
  );
  console.log(
    JSON.stringify({
      status: 'dry-run',
      account: username,
      watches: watches.length,
      exactMatches: exact.length,
      possibleWholeSecondMatches: sameSecond.length,
      unmatched: watches.length - exact.length - sameSecond.length,
    }),
  );
}

void main().catch((error: unknown) => {
  console.error(
    `error: ${error instanceof YoutubeImportError ? error.message : 'Preview failed; check the archive and CouchDB configuration.'}`,
  );
  process.exitCode = 1;
});
