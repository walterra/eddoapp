# YouTube history archive

## Status

The JSON parser lives in `packages/web-api/src/youtube/takeout.ts`; the manual CLI imports bounded HTML ZIP exports.
Preferences → External Integrations provides dedicated YouTube Google consent, renewal, status, and disconnection.
The backend uses `google-auth-library` and the official `@googleapis/dataportability` client.
`pnpm youtube:import` archives source HTML, watch events, and metadata-only todos without external provider calls.
Connecting does not start an import; `importsEnabled=false` describes the absent automatic Google export pipeline.
UI uploads and automatic Google export scheduling remain unimplemented.
Setup: `docs/youtube-history-setup.md`. Manual import: `docs/youtube-history-import.md`.

## Authorization

Authenticate connection operations through Eddo bearer headers; reject query-string tokens.
Bind single-use consent state to an HTTP-only browser cookie and PKCE verifier for ten minutes.
Maintain one pending flow per account; reject stale callbacks after restarts or replacement flows.
Revalidate active account status before code exchange and save against the original registry revision.
Concurrent account changes fail closed rather than overwriting preferences or restoring disconnected credentials.

Encrypt refresh tokens with account-bound AES-256-GCM under a dedicated server key.
Store ciphertext in the registry entry's server-only `youtubeHistoryOAuth` field, outside preferences.
Never include this field in profile, preference, or connection-status responses.
Record consent expiry only when Google reports it; do not infer 180-day access.
Disconnect clears local credentials and pending consent before attempting Google token revocation.
Revocation failure returns a bounded warning; local credentials remain cleared.
Request logging excludes the callback URL; handlers return bounded errors without provider response data.
Callback handling replaces URL attributes on the active HTTP span with the public route path.
Google revocation sends tokens in the form body, not the URL.
Deployment proxies and additional telemetry layers must also redact callback query strings.
Pending flows remain in process memory; restarts require a new consent attempt.
Run consent initiation and callback on the same web-api instance until a shared state store exists.

## Ingestion

Use downloaded Google Takeout HTML ZIP files for manual backfill; retain the separate pure JSON parser.
Google's Data Portability API remains the planned recurring-import source.
Request `https://www.googleapis.com/auth/dataportability.myactivity.youtube` through a separate OAuth consent flow.
Do not combine Data Portability scopes with Gmail scopes or previously granted scopes.
Check location eligibility and production OAuth verification before enabling recurring imports.
Testing-status OAuth applications receive seven days of access.
Time-based consent grants 30 or 180 days; renewal requires user consent.

Persist archive job IDs before polling. Download completed exports through their signed URLs.
Never log signed URLs, tokens, archive contents, or watch history.
Respect the API's next-export timestamp and minimum 24-hour interval.
Advance the import cursor only after persistence succeeds; overlap windows and deduplicate events.
Validate the downloaded export schema against a real sample before sharing the Takeout adapter.

The Takeout parser accepts a JSON array, normalizes supported public video URLs, and reports skipped records.
Missing URLs, malformed timestamps, search activity, and removed-video placeholders are skipped.
Channel metadata is optional. Localized title prefixes remain intact unless they match `Watched `.
The CLI requires exactly one owner-channel CSV and one supported watch-history HTML entry in the selected ZIP.
Match the explicitly selected personal channel ID against its owner row before opening history.
Require an explicit Eddo username or registered Eddo email; never infer the destination from the Google account.
Watch rows do not identify viewer email or viewer channel; creator links cannot establish viewer identity.

Read only the required entries; never decompress uploaded videos or extract ZIP paths to disk.
Bound history to 16 MB, owner CSV to 64 KB, records to 100,000, and individual record text to 100 KB.
Parse HTML in 64 KB chunks without constructing a full-page DOM.
Preserve exact HTML, including skipped activities, as a gzip attachment under a SHA-256 source identity.
Fail closed on unsupported watched-video timestamps, owner mismatches, duplicate required entries, or unsupported layouts.
Honor explicit CET, CEST, UTC, and GMT offsets rather than the machine's timezone.

## Identity and storage

Scope web operations to the authenticated Eddo account.
Scope local CLI operations to the explicitly selected active registry account with write permission.
Revalidate account and database identity before every write batch.
Use `youtube:<videoId>` as the todo external ID, independent of watch timestamp.
Use a SHA-256 hash of video ID and normalized watch timestamp for watch-event identity.
Preserve rewatches as distinct events; repeated imports do not create duplicate events or todos.
Write immutable source first, immutable watch events second, and todos last.
Use a one-hour database-local lease to serialize manual imports per account.
Write serial batches of at most 100 documents with a 100-millisecond pause between batches.
Check every bulk response; failures preserve completed batches for an explicit resumable rerun.
Todo writes use CouchDB revisions and never overwrite concurrent edits.
Reject existing duplicate external IDs, planned ID collisions, and tombstones during preflight.
Store first and last watch timestamps separately from todo completion.
Default to completed archive entries in context `watch-history`, tagged `source:youtube`.
A history event does not establish full-video completion or watch duration; active tracking remains empty.
Preserve existing user-authored todo fields and unrelated metadata; union only import-owned watch/source metadata.
New todo IDs use first-watch timestamps with deterministic subsecond disambiguators, not inferred playback precision.
Archive versions remain separate from todo views and Elasticsearch todo indexing; normal browser replication still includes them.

## Flyout playback

Recognize only a single valid eleven-character `youtube:videoId` string in todo metadata.
Render the video panel above the description in view mode; do not inject iframe HTML into descriptions.
Load the player automatically when the flyout opens; do not start playback automatically or fetch a separate thumbnail.
Use a fixed `youtube-nocookie.com` embed origin, disable autoplay, and offer explicit player unloading.
Keep an Open on YouTube fallback for videos that cannot play in embedded contexts.
Reload the player when the selected todo or video changes; closing the flyout unmounts playback.
Loading the player connects to YouTube; privacy-enhanced embedding does not imply zero third-party data processing.
This presentation requires no database rewrites or enrichment requests.

## Enrichment

The metadata-only import skips transcripts, Jina, and generated summaries entirely.
Titles and creator attribution come from Takeout; do not invent content summaries from titles.
Separately approved `pnpm youtube:enrich` runs add publisher descriptions and chapter links through Jina, never model generation.
Select by any source watch event in the requested local month and validate each existing todo's source/video binding.
Target publisher-description DOM only; never fall back to comments, recommendations, transcripts, or full-page content.
Archive raw extraction separately before applying attributed publisher text.
Mark output-limit captures as partial instead of claiming complete descriptions.

Persist a lifetime 200,000-token job budget and reserve 4,000 tokens before each potentially billable request.
Track reported charged tokens separately from output tokens and conservative failed-attempt reservations.
Reuse already-paid pilot captures and include discarded pilot requests in the initial budget accounting.
Run one request at a time with a two-second pause, bounded transport time, response bytes, and output tokens.
Pause on authentication/billing/authorization/rate-limit errors or three consecutive extraction failures.
Do not automatically retry failed or ambiguous requests; budget pauses never raise the approved ceiling.

Persist scope, reservations, results, and capture-application checkpoints through account-scoped CouchDB job documents.
A captured checkpoint resumes application without fetching again; these jobs contain no model or agent loop.
Apply only to untouched import descriptions and preserve user edits or revision conflicts.
Existing enriched descriptions avoid repeat provider calls; missing todos remain deleted.
Use the same account maintenance lease and authorization revalidation as manual imports.
Do not silently queue the content-preserving URL cleanup worker for imported videos.
Any future generation must reuse Pi Durable checkpoints and concurrent-edit protection rather than introducing another agent loop.
Usage and recovery: `docs/youtube-history-enrichment.md`.

## Delivery gates

1. Validate bounded HTML/ZIP parsing, source identity, timezone conversion, and malformed-record rejection.
2. Test deterministic events, resumable storage, edit preservation, account locks, and zero-write reruns.
3. Review a dry-run against the explicitly selected destination before applying a backfill.
4. Verify source/event/todo counts and a zero-todo-write preview after applying.
5. Add persisted Data Portability jobs, consent expiry handling, daily scheduling, and replay tests separately.

## References

- https://developers.google.com/data-portability/user-guide/time-based
- https://developers.google.com/data-portability/user-guide/scopes
- `spec/url_content_cleanup.md`
