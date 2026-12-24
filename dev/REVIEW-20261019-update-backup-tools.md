# Code review: 20261019-update-backup-tools

## Verdict

**Changes required before merge.** The shared archive pipeline improves backup integrity and restore safety. Two restore regressions remain: validation accepts input the restore engine rejects after target deletion, and automatic archive selection chooses metadata sidecars.

## Scope and evidence

- Base: `c846bd3c6bfd3efbfbc3bd0bba4399a8f8b4cf7e` (merge base with local `main`).
- Reviewed implementation: `4edf5d49` (`fix: make CouchDB backups complete and restores safe`).
- Final branch tip: `b7f9803a` (`chore: changeset`), added during review. Its only additional file was reviewed separately.
- Scope: 32 committed files. Uncommitted and untracked content excluded.
- Confirmed reviewed implementation files matched committed content before running checks.
- No production databases or application servers were used. Integration tests created disposable CouchDB infrastructure.

### Executed checks

| Check | Result |
| --- | --- |
| `pnpm test:backup` | PASS: 47 tests across 7 files |
| `pnpm test:integration:backup` | PASS: 4 tests against a disposable CouchDB container |
| `pnpm tsc:check:backup` | PASS |
| Targeted ESLint over backup/restore scripts and integration test | PASS |
| Local fixture reproductions of required findings | Both reproduced |

Full application tests, full repository lint, and `pnpm check:commit` were not run. No implementation changes or commits were made by this review.

## High-level assessment

### Architecture and patterns

- Shared `createBackupArchive` and `restoreBackupArchive` functions remove divergent CLI implementations. Small functional modules separate transport, inspection, attachments, metadata, and orchestration.
- Explicit directory arguments replace temporary environment mutation. Returning the exact published archive prevents scheduler fallback to older files.
- Zod validates network responses and sidecars at boundaries. UTF-8-decoded streams address multibyte boundary corruption.
- Private files, partial archive publication, checksums, and security sidecars improve recovery hygiene.
- The scheduler remains an existing class behind a factory. This predates the branch; new modules follow the preferred functional style.
- The new ambient declaration is appropriately narrow, but it duplicates options in `backup-utils.ts`. Several existing and new inline types still differ from project conventions.

### Database-centric and offline-first behavior

- CouchDB remains the recovery source of truth. Archive handling preserves database documents rather than applying todo-specific transformations.
- Integration tests exercise revision conflicts, tombstones, design documents, binary attachments, Unicode, and security settings. This coverage matches offline-first recovery risks.
- Documentation correctly excludes unsynced browser data and `_local` documents. It warns that connected PouchDB clients can replay newer changes after recovery.
- Requiring a stable source is conservative and documented. It can prevent successful routine backups on continuously active databases; operational monitoring and maintenance windows remain necessary.
- Source and restore inventories currently cover winning live revisions only. They do not independently prove every conflict leaf or tombstone survived; see N1.

## Required changes

### R1 — P1: Align pre-deletion validation with the actual restore format

**Locations:** `scripts/backup_inspection.ts:27-56`, `scripts/restore.ts:47-50`, `scripts/restore-interactive.ts:157-158`.

`visitBatch` accepts a single document object as a valid record. `validateBackupArchive` therefore approves a legacy NDJSON file such as:

```json
{"_id":"a","_rev":"1-a"}
```

The installed couchbackup engine accepts document **arrays**, not individual document objects. Its `includes/restoreMappings.js` rejects this line as neither an array nor metadata. Both CLI restore paths delete/recreate the target after preflight succeeds, before the engine encounters that incompatibility.

**Reproduced:** `validateBackupArchive` returned `errors: []` for the single-object fixture. Engine source confirms it rejects the same record shape.

**Impact:** A file reported as valid can erase the destination and then fail without importing its documents. The second validation inside `restoreBackupArchive` repeats the same permissive check and does not protect the target.

**Fix:** Reject unsupported record shapes before destructive preparation, or normalize supported legacy formats into an engine-compatible temporary archive first. Align header positioning rules too: inspection skips leading blank lines, while couchbackup recognizes a header only on physical line one.

**Regression coverage:** Exercise both destructive entry points with single-object NDJSON and misplaced-header fixtures. Assert the target is never recreated for unsupported input. If normalization is selected, verify a successful disposable round trip.

### R2 — P2: Exclude sidecars from automatic latest-backup selection

**Locations:** `scripts/backup_metadata.ts:21-22` (new sidecar convention), `scripts/backup-utils.ts:71-90` (existing selector), `scripts/restore-helpers.ts:44-45` (consumer).

Every new backup creates `<archive>.json.metadata.json`. `getLatestBackupFile` still selects any filename starting with `<database>-` and ending with `.json`, then reverse-sorts names. The metadata filename sorts ahead of its matching archive.

**Reproduced:** With an archive and its sidecar in a temporary directory, `getLatestBackupFile('eddo_test', directory)` returned:

```text
eddo_test-2026-10-19T20-00-00-000Z.json.metadata.json
```

**Impact:** Restore commands specifying a database but omitting an archive select the sidecar and fail validation instead of restoring the latest backup. This is introduced by publishing sidecars without updating the existing selector. Current validation prevents deletion in this particular failure.

**Fix:** Reuse the published-archive filename parser or `getAllBackupFiles`, filter by exact database, and select the newest archive. Exclude sidecars and partial files explicitly.

**Regression coverage:** Create multiple dated archives with metadata, logs, and partial files; assert automatic selection returns the latest completed document archive.

## Nice to haves

### N1 — Strengthen completeness verification beyond live winners

**Locations:** `scripts/backup_transport.ts:65-71`, `scripts/backup_metadata.ts:33-40,61`, `scripts/backup_restore.ts:43-52`.

`_all_docs` records winning live revisions, excluding losing conflicts and deleted documents. An archive missing only those records can pass inventory validation, and post-restore verification would not detect their absence. Checksums prove consistency with the generated archive, not completeness against the source.

The real integration round trip passes, so no ordinary-path loss was observed. Strengthen the claimed completeness guarantee with an all-leaf/deletion inventory, or explicitly distinguish live-winner verification in documentation. Add negative tests that omit a losing leaf and a tombstone while retaining every winning live revision. This matters when old browser replicas reconnect after recovery.

### N2 — Preserve actionable, credential-safe failure diagnostics

**Locations:** `scripts/backup.ts`, `scripts/backup-scheduler-helpers.ts`, `scripts/backup-scheduler.ts`, `scripts/restore.ts`.

Broad catches replace timeout, permission, disk, validation, and concurrent-write failures with generic messages. Credential suppression is valuable, but operators lose the failure category needed to repair scheduled backups. Preserve typed or sanitized reasons and HTTP/status codes without logging authenticated URLs or raw library errors.

### N3 — Propagate configured timeouts through metadata requests

**Location:** `scripts/backup_transport.ts:46`.

Metadata and attachment verification requests always time out after 60 seconds, regardless of interactive `--timeout`. Large `_all_docs` responses or attachment reads can fail despite the documented 120-second workaround. Pass a shared request policy through transport and archive orchestration, and test timeout propagation.

### N4 — Return structured failures for malformed sidecars

**Location:** `scripts/verify-backup.ts:19`.

The first `readBackupMetadata` runs outside the validation catch. Malformed JSON or invalid metadata therefore rejects the entire directory verification, skipping later archives and losing the per-file diagnostic. Catch metadata parsing inside the per-file result path and continue verifying the remaining files.

### N5 — Reduce redundant full-archive scans and bound inventory memory

**Locations:** `scripts/backup_metadata.ts`, `scripts/verify-backup.ts`, `scripts/backup_restore.ts`.

Creation scans attachments, scans documents, and hashes the archive. Additional scheduler verification repeats inspection, and destructive CLI restore validates before recreation and again inside the shared helper. Inventories and revision sets also grow with document count. Consolidate compatible scans, avoid duplicate inspection in `validateBackupFile`, and benchmark large archives before increasing concurrency.

### N6 — Tighten publication durability and recovery guidance

**Location:** `scripts/backup_archive.ts:35-40`.

The final archive rename is a useful publication marker, but three separate renames are not a durable transaction. A crash can leave an orphan published sidecar or log. No `fsync` establishes power-loss durability. Consider syncing files/directories and documenting orphan cleanup if stronger disaster-recovery guarantees are needed.

### N7 — Extend automated quality gates

The dedicated type check excludes tests, and the integration configuration/test is outside its include patterns. Formatting scripts still check only `packages`, not these scripts. Add explicit formatting and test/config type-check coverage. Keep the experimental attachment round trip in a scheduled or CI Docker lane; it is not part of the default unit command.

## File-by-file review

References to R/N entries identify findings above; other rows indicate no additional issue found in the committed change.

| File | Assessment |
| --- | --- |
| `.changeset/complete-couchdb-backups.md` | Correct root package and patch scope; release message covers user-facing recovery improvements. |
| `README.md` | Clear scope, private files, partial publication, compatibility, and offline exclusions. Completeness wording needs the N1 qualification. |
| `docs/07_disaster-recovery.md` | Improved executable guidance, maintenance isolation, off-host copies, and PouchDB reconciliation warnings. Timeout workaround is limited by N3. |
| `package.json` | Adds focused regression/integration commands and a commit-time type check. Test filename filtering selects the intended backup tests. See N7. |
| `pnpm-lock.yaml` | Matches the new `@types/prompts` development dependency; no runtime dependency change. |
| `scripts/backup-interactive.ts` | Delegates to the shared writer, redacts displayed URLs, and stops spinners on failure. No new independent archive path. |
| `scripts/backup-retention-utils.ts` | Removes matching metadata/log companions and preserves dry runs. Archive-first deletion can leave harmless orphan companions after a filesystem error. |
| `scripts/backup-retention.ts` | Re-export repairs access to default retention configuration without changing policy. |
| `scripts/backup-scheduler-helpers.ts` | Uses the returned archive path and treats verification failure as backup failure. Explicit directory injection removes environment mutation. See N2. |
| `scripts/backup-scheduler.ts` | Explicit full-server discovery, failure status, and retention gating improve safety. Existing class architecture is unchanged. See N2. |
| `scripts/backup-utils.ts` | Attachment/full-mode defaults and private new directories are appropriate. Existing latest-file filtering is incompatible with sidecars: R2. |
| `scripts/backup.ts` | Small functional entry point, encoded database URL, exact return path, nonzero failure exit. Generic diagnostics: N2. |
| `scripts/backup_archive.test.ts` | Covers basic structure, duplicate revisions, attachment stubs/digests, empty archives, and discovery. Add engine-format rejection cases: R1. |
| `scripts/backup_archive.ts` | Exclusive private writes and output flush precede final publication. Stable source comparison fails closed. Durability improvement: N6. |
| `scripts/backup_attachments.ts` | Compares decoded bytes against immutable source revisions; handles compressed digest differences. Serial source reads add cost; timeout remains fixed: N3/N5. |
| `scripts/backup_inspection.ts` | UTF-8 streaming, Zod document boundaries, duplicate detection, and attachment digest checks are useful. Accepted grammar diverges from the engine: R1. |
| `scripts/backup_integration.config.ts` | Isolated Node configuration, explicit include, and bounded Docker startup/test timeouts. Add type-check coverage: N7. |
| `scripts/backup_metadata.ts` | Versioned Zod sidecar, SHA-256, source inventory, and private exclusive writes are well separated. See R2 and N1/N5. |
| `scripts/backup_restore.ts` | Shared UTF-8 restore and post-import security/inventory handling remove duplication. Completeness is live-winner-only: N1. |
| `scripts/backup_restore_safety.test.ts` | Covers declined confirmation, malformed JSON, and dry runs before deletion. Missing structurally accepted but engine-incompatible inputs: R1. |
| `scripts/backup_scheduler_failures.test.ts` | Covers failed verification, no fallback, discovery rejection, and explicit full-server scope. Add CLI exit-status tests and retention suppression assertions. |
| `scripts/backup_transport.ts` | Validated responses, decoded Basic credentials, stripped URLs, redirect rejection, and request timeout improve boundary safety. See N1/N3. |
| `scripts/backup_workflow.test.ts` | Covers permissions, publication failure, source mutation, corruption, inventory mismatch, and paired retention. Add negative conflict/tombstone completeness tests: N1. |
| `scripts/couchbackup.d.ts` | Removes implicit untyped library usage for the supported surface. Avoid option duplication as library usage grows. |
| `scripts/integration-tests/backup_restore.test.ts` | All four real CouchDB tests passed. Strong positive-path coverage; does not test automatic selection or destructive CLI preflight: R1/R2. |
| `scripts/restore-helpers.ts` | Uses shared restore, redacts destination output, and verifies against the explicit server. Automatic context still consumes the sidecar-vulnerable selector: R2. |
| `scripts/restore-interactive-prompts.ts` | Correctly retains numeric file size and formats it at display time. |
| `scripts/restore-interactive.ts` | Moves final confirmation and validation before recreation. Correct ordering, but validation grammar remains unsafe: R1. |
| `scripts/restore.ts` | Loads environment configuration and returns nonzero on explicit restore failure. Pre-deletion validation needs R1; diagnostics need N2. |
| `scripts/tsconfig.backup.json` | Adds strict checking using repository settings without build references. Tests/config coverage remains incomplete: N7. |
| `scripts/verify-backup.ts` | Supports valid empty archives and excludes sidecars in directory discovery. Returns failure status reliably for explicit verification. See N4/N5. |
| `vitest.config.ts` | Includes new colocated backup unit tests without adding Docker integration tests to the default suite. |

## Recommended merge gate

1. Resolve R1 and R2 with regression tests.
2. Rerun backup unit tests, disposable integration tests, and `pnpm check:commit`.
3. Confirm the documented recovery procedure against a disposable database before production use.
