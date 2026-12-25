# URL content cleanup

## Ownership

MCP fetches public pages, archives raw Markdown, and stores todos. The assistant owner runs cleanup through Pi Durable.
The interactive model does not select maintenance tools or carry captured content through conversation history.
All captures and operations remain scoped to the authenticated account.

## Save contract

Explicit `urlCaptureRef` saves and automatic empty read-later URL saves enter the same pipeline.
MCP archives the source in a `url_capture_alpha1` document before creating the todo.
The todo initially contains user notes and the original link, with `web:cleanupStatus=pending`.
Its metadata references the archive through `web:sourceCaptureId` and hashes notes in `web:cleanupBaseHash`.
Extraction failure preserves the link and reports `web:captureStatus=unavailable` without queuing cleanup.

## Worker contract

One background task per account scans pending jobs every 30 seconds in a dedicated native conversation.
Load, model cleanup, and application have separate persisted checkpoints.
The model receives only a cleanup instruction and archived source, without tools, chat history, or memories.
Cleanup preserves primary content, attribution, meaningful links, images, lists, tables, and code.
It removes boilerplate and duplication; it does not summarize articles or abbreviate short posts.
The configured model, generation limits, inference transport, and telemetry wrapper apply to cleanup calls.

Authorization and credentials are revalidated before model execution and external operations.
Shutdown preserves the current phase. A restart after model-output commit resumes application without regenerating content.
Transient storage or authorization outages retain the phase and retry after 30 seconds.
Incomplete, empty, or failed model output settles the job as failed; it never replaces notes with raw boilerplate.

## Application contract

`completeUrlCleanup` checks the source reference and description hash against the current todo revision.
A concurrent description edit settles as `skipped`, preserving the edit.
Successful cleanup appends content after notes and settles as `completed`.
Missing primary content or failed generation settles as `failed`, preserving notes and the link.
Repeated application of a settled outcome does not append content or create another audit event.
Deleted todos and changed source references are no-ops. Revision conflicts retry through the worker.

Raw captures remain separate from descriptions after completion and cache expiry. Database backups include them.
Archives have no automatic retention policy. Existing todos are not automatically migrated or rewritten.
Deploy the MCP server and assistant owner together; absent workers leave jobs pending rather than losing source data.
