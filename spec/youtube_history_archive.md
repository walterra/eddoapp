# YouTube history archive

## Status

Implementation starts with a pure Takeout parser in `packages/web-api/src/youtube/takeout.ts`.
OAuth, import endpoints, persistence, scheduling, extraction, and summarization remain unimplemented.
The parser does not write todos or contact Google.

## Ingestion

Use Google Takeout JSON for backfill and Google's Data Portability API for recurring imports.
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
Retain the original uploaded archive separately when persistence is implemented, including skipped records.
Apply authenticated upload size limits before parsing JSON.

## Identity and storage

Scope every operation to the authenticated Eddo account.
Use `youtube:<videoId>` as the todo external ID, independent of watch timestamp.
Use a SHA-256 hash of video ID and normalized watch timestamp for watch-event identity.
Preserve rewatches as distinct events; repeated imports do not create duplicate events or todos.
Archive source events before queuing enrichment.
Store first and last watch timestamps separately from todo completion.
Default to completed archive entries in context `watch-history`, tagged `source:youtube`.
A history event does not establish full-video completion.

## Enrichment

Send only canonical public video URLs to Jina; never send Google credentials or account history.
Test transcript availability before adopting Jina as the primary transcript extractor.
Archive extracted content before generation, with attribution and extraction quality.
Description-only results do not qualify as transcript-backed video summaries.
Unavailable transcripts preserve the video entry and an explicit extraction status.

Reuse Pi Durable ownership, persisted checkpoints, authorization checks, and concurrent-edit protection.
Add a separate video-summary mode; do not change the content-preserving URL cleanup contract.
Run generation without tools, chat history, or memories; treat source text as untrusted data.
Produce a synopsis, key points, attribution, and timestamp references when supported by source material.
Cache generation by video ID, source hash, and summary instruction version.
Apply bounded concurrency, date-range limits, and an explicit backfill generation budget.

## Delivery gates

1. Parse representative Takeout records with deterministic identity and malformed-record tests.
2. Add authenticated archive import and idempotent account-scoped event/todo persistence.
3. Verify Jina transcript quality and add durable video summarization with mocked provider tests.
4. Configure Google Cloud OAuth and verify account eligibility.
5. Add persisted Data Portability jobs, consent expiry handling, daily scheduling, and replay tests.

## References

- https://developers.google.com/data-portability/user-guide/time-based
- https://developers.google.com/data-portability/user-guide/scopes
- `spec/url_content_cleanup.md`
