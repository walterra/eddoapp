# Enrich YouTube history with publisher metadata

Adds publisher descriptions and chapter links to existing imported video todos.
Uses Jina Reader only. It never requests transcripts or generates AI summaries.
The metadata-only Takeout import remains independent and makes no provider calls.

## Scope a run

Configure `JINA_API_KEY` server-side in `.env` and import the Takeout metadata first.
Run from the repository root:

```bash
pnpm youtube:enrich \
  --archive /absolute/path/to/takeout-part-containing-history.zip \
  --username <eddo-username> \
  --owner-channel <personal-channel-id> \
  --month 2026-11 \
  --timezone Europe/Vienna
```

Without `--apply`, the command performs a dry-run and makes no Jina calls or database writes.
Selection includes any watch event in the local calendar month, not only the todo's first watch or due date.
The command resolves deterministic imported todo IDs through CouchDB's primary index rather than scanning all todos.
Every selected todo must reference the imported source archive and expected video ID.

Add `--apply` after reviewing the target count and account.

## Extraction

The fixed browser recipe expands the publisher's description and targets `ytd-watch-metadata #description-inline-expander`.
It removes collapsed duplicates and description controls, then normalizes publisher redirect destinations.
The request excludes comments, recommendations, images, and transcript panels.
Only canonical public video URLs and the Jina key leave Eddo; Google credentials and watch timestamps do not.
Requests have a 55-second transport timeout and a 500 KB response limit.
Blocked pages, different source videos, short empty-like descriptions, and comment sections fail validation.
No full-page fallback runs after extraction failure.

The applied text identifies itself as a publisher description, includes source attribution, and disclaims AI summarization.
Descriptions at the output limit receive an explicit partial-content notice.
No duration or full-video completion claim derives from extraction.
Raw Markdown remains in separate `youtube_video_capture_alpha1` documents.

## Token and request limits

Each persisted job has a lifetime 200,000-token ceiling.
The worker reserves 4,000 tokens before every potentially billable request, including uncertain or failed attempts.
It also records Jina-reported charged usage separately from response output length.
Response limits are 2,000 output tokens and a 4,000-token request budget.
The observed pilot charged 4,000 tokens even when output was reduced to 1,000 tokens.
Do not assume smaller output always reduces the bill.

The worker uses one request at a time and waits two seconds between requests: at most 30 RPM before latency.
It pauses immediately on HTTP 401, 402, 403, or 429, and after three consecutive extraction failures.
It never retries failed or ambiguous in-flight requests automatically.
A budget pause leaves remaining video todos untouched; it does not expand the approved budget.
Reported usage can be lower than reserved usage when failed attempts provide no billing information.
Inspect the provider dashboard before treating unused reservations as available credit.
The Reader free-key RPM allowance is not an unlimited free-token allowance.

## Preserve already-paid pilot results

Previously inspected responses can seed a new job:

```bash
pnpm youtube:enrich \
  --archive /absolute/path/to/history.zip \
  --username <eddo-username> \
  --owner-channel <personal-channel-id> \
  --month 2026-11 \
  --pilot-directory /private/path/to/pilot-responses \
  --pilot-tokens <all-charged-pilot-tokens> \
  --pilot-requests <all-pilot-requests> \
  --apply
```

Pilot files use `<videoId>.json` names and the original targeted-description response format.
Include every request's cost, including discarded experiments, in pilot accounting.
Seeding archives and applies available captures without making another Jina request.
Pilot accounting initializes a new job only; existing job accounting always takes precedence.

## Storage and recovery

One database-local maintenance lease serializes imports and enrichment for the selected account.
The runtime revalidates account status, write permissions, database identity, and lease ownership before side effects.
A `youtube_description_job_alpha1` document records scope, budget reservations, capture references, and outcomes.
An archived capture checkpoint resumes application without another provider request.
A request left in `requesting` after interruption remains ambiguous and does not retry automatically.

Application accepts only the untouched metadata-import description.
User-authored descriptions remain unchanged, and revision conflicts preserve concurrent edits.
Previously applied captures do not append twice; already enriched todos avoid repeat requests.
Deleted todos remain deleted while their raw captures remain archived.
No retention policy or automatic rollback runs.

Results distinguish completed descriptions, partial descriptions, failed extraction, preserved edits, missing todos, and conflicts.
A completed job means enumeration finished; inspect result counts before claiming every video was enriched.
A paused job retains all completed work and its remaining untouched scope.

## Related guides

- [Metadata-only Takeout import](youtube-history-import.md)
- [Google OAuth setup](youtube-history-setup.md)
- [Archive contract](../spec/youtube_history_archive.md)
