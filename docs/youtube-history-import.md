# Import YouTube Takeout watch history

Imports metadata without Jina, Google API requests, transcripts, or model calls.
The local CLI operates independently of the Google OAuth connection.

## Select the source and destination

Use the ZIP containing both files:

```text
Takeout/YouTube and YouTube Music/channels/channel.csv
Takeout/YouTube and YouTube Music/history/watch-history.html
```

Supply the intended personal YouTube channel ID and an explicit destination Eddo username or email.
The Google account email can differ from the email registered with Eddo.
Confirm the personal channel ID in YouTube's advanced settings before importing.
Channel metadata identifies the exported channel; individual watch records do not identify the viewer's email or channel.
Do not infer viewer identity from video-creator links.

The importer rejects missing, duplicated, or mismatched owner/history entries.
Exports with other languages, layouts, or unsupported timestamp zones fail closed.
It currently supports English history cells with explicit CET, CEST, UTC, or GMT timestamps.
The earlier JSON parser remains separate; this CLI accepts the inspected HTML ZIP format.

## Preview

Run from the repository root, with CouchDB configured in `.env`:

```bash
pnpm youtube:import \
  --archive /absolute/path/to/takeout-part-containing-history.zip \
  --username <eddo-username> \
  --owner-channel <personal-youtube-channel-id> \
  --dry-run
```

Use `--email <registered-eddo-email>` instead of `--username` when selecting by Eddo email.
The command defaults to dry-run when neither `--dry-run` nor `--apply` is supplied.
It prints account, database, source identity, event counts, planned todo writes, and date range.
It performs no import writes and requires the existing `externalId-index` in the user's database.
The importer never creates a missing account or chooses another destination automatically.

## Apply

Review the preview, then replace `--dry-run` with `--apply`.
The CLI requires an active account with write permission and rechecks authorization before every write batch.
A database-local lease permits only one manual YouTube import per account for up to one hour.
Expired leases stop subsequent writes; crashed runs release ownership through expiry.
Writes run serially in batches of at most 100 documents, with 100 milliseconds between batches.

The importer writes:

1. An immutable source document with the exact HTML compressed as a gzip attachment.
2. Immutable watch-event documents, keyed by video ID and normalized timestamp hash.
3. One todo per distinct video, matched by `youtube:<videoId>` external ID.

New todos use context `watch-history`, tag `source:youtube`, and the latest watched-video title.
The due date reflects the first watch; completion reflects the last watch represented in the initial import.
Completion marks archive placement, not evidence that the entire video was watched.
Active tracking remains empty; no watch duration is inferred.
Source timestamps retain their explicit timezone offsets when converted to UTC.

Existing todos retain title, description, tags, dates, completion, notes, and unrelated metadata.
Only import-owned `youtube:` metadata receives additional watch timestamps and source references.
Metadata preserves creator attribution, first/last watch, watch count, and source channel identity.
Todo IDs use the first watch timestamp plus a deterministic subsecond disambiguator; metadata retains the exact event timestamp.
ID collisions and existing tombstones stop preflight rather than overwriting or resurrecting documents.
Duplicate existing external IDs also require manual resolution.

Searches, posts, ads, surveys, external visits, playlists, comments, and uploaded videos remain excluded from video todos.
The compressed HTML archive preserves skipped source activity.

## Resource bounds

The importer scans ZIP entries lazily and opens only the two required entries.
It never extracts files to disk or reads uploaded-video payloads.
History decompression is bounded to 16 MB and owner CSV data to 64 KB.
The HTML parser consumes 64 KB chunks without constructing a full-page DOM.
The bounded source buffer supplies the archival gzip attachment and SHA-256 identity.
Limits also cap archive entries, activity records, and individual record text.

## Verify and resume

Repeat the same dry-run after a successful import. Expected todo writes: zero.
An identical apply reuses existing source/event documents and performs no todo updates.
Overlapping exports union timestamps rather than counting the same event twice.

Interrupted imports remain resumable: source and event documents precede todo writes.
The CLI reports per-document bulk errors instead of hiding partial failures.
Retry only after resolving account, lock, identity, or storage errors.
Concurrent todo edits produce revision conflicts; rerunning builds a new plan that preserves those edits.
Do not delete import lock documents while a process still owns them.

Source and watch-event documents live in the user's CouchDB database and participate in its backups.
They use dedicated versions, separate from todo views and Elasticsearch todo indexing.
Browser replication includes these archive documents, so large backfills still produce sync traffic.
No automatic retention or rollback command is provided.

## Google connection

[Google OAuth setup](youtube-history-setup.md) configures future Data Portability exports.
Automatic Google export scheduling and UI archive uploads remain unimplemented.
Transcript retrieval and generated summaries are excluded from the metadata-only import.
[Optional publisher-metadata enrichment](youtube-history-enrichment.md) adds descriptions and chapter links through a separately budgeted Jina run.
