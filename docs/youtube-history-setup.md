# YouTube history authorization

Connect Google from **Preferences → External Integrations → YouTube History**.
The Google connection provides authorization, renewal, status, and disconnection only.
Connecting does not import history or generate summaries.
Use the [Takeout import CLI](youtube-history-import.md) to archive downloaded watch-history metadata.
UI uploads and scheduled Google exports remain unimplemented.

## Preview a Google export

Run from the repository root with the web API environment in `.env`. Use a new directory outside the repository under a private parent directory.

```sh
pnpm youtube:export --username walterra --directory "$HOME/eddo-youtube-preview" --start
pnpm youtube:export --username walterra --directory "$HOME/eddo-youtube-preview" --resume
```

Repeat `--resume` while the job is pending. The command downloads ZIP parts and summarizes watch events in Google’s `MyActivity.json` without writing to CouchDB. Unsupported ZIP parts are labeled separately from a recognized activity file with zero linked watch events.

Preview a downloaded ZIP without calling Google:

````sh
pnpm youtube:export --preview "$HOME/eddo-youtube-preview/archive-1.zip"
``` The directory contains private Google activity data; remove it when finished.

For a bounded export with time-based consent, add `--start-time <UTC timestamp>` to `--start` and use a new directory. Resume reports Google's `exportTime` when available. Once imports support these archives, use the last successfully imported `exportTime` minus an overlap window as the next start time. The CLI does not maintain an import checkpoint.

Compare a downloaded activity archive against an Eddo account before importing:

```sh
pnpm youtube:portability-preview --archive "$HOME/eddo-youtube-preview/archive-1.zip" --username walterra
```

This read-only check reports exact matches, possible matches with Takeout's whole-second timestamps, and unmatched watch events. It does not verify archive ownership, import records, or call Jina.

If `--start` fails after creating the directory but before saving a job ID, Google may have accepted the request. Do not immediately start another export. Google requires at least 24 hours between export requests.
[Optional Jina enrichment](youtube-history-enrichment.md) adds publisher descriptions and chapters through a separately budgeted CLI run.

## Configure Google Cloud

1. Create a dedicated Google Cloud project for YouTube, separate from Gmail.
2. Enable the **Data Portability API**.
3. Configure OAuth branding, audience, and test users.
4. Request only this scope for the YouTube connection:

   ```text
   https://www.googleapis.com/auth/dataportability.myactivity.youtube
````

5. Create a **Web application** OAuth client in the dedicated YouTube project.
6. Register the exact callback URI:

   ```text
   http://localhost:3000/api/youtube/oauth/callback
   ```

Use the public HTTPS origin in production. HTTP callbacks work only on loopback outside production.
The callback cannot contain query parameters, fragments, or embedded credentials.
Do not combine Data Portability scopes with identity, Gmail, or previously granted scopes.
A separate project isolates consent and revocation from Gmail's project-wide Google grants.

## Configure Eddo

Set these variables on the web-api server:

```dotenv
YOUTUBE_GOOGLE_CLIENT_ID=<dedicated-client-id>
YOUTUBE_GOOGLE_CLIENT_SECRET=<dedicated-client-secret>
YOUTUBE_GOOGLE_REDIRECT_URI=http://localhost:3000/api/youtube/oauth/callback
YOUTUBE_TOKEN_ENCRYPTION_KEY=<base64-encoded-32-byte-key>
```

Generate the encryption key once:

```bash
openssl rand -base64 32
```

Keep credentials and the encryption key out of browser configuration and version control.
Restart the web API after configuration changes.
Open External Integrations and select **Connect Google**. Allow the authorization tab to open.
Choose time-based access when Google offers 30 or 180 days.
Close the callback tab and return to preferences; status refreshes on window focus.
Use **Refresh status** when the browser does not emit a focus event.

## Eligibility and expiration

Google restricts Data Portability access by location and account eligibility.
Production applications require the applicable Google OAuth verification process.
Testing-status applications receive seven days of access, regardless of the selected duration.
The UI displays consent expiration when Google supplies it.
Select **Renew Google access** to authorize another period.
Future recurring imports must respect Google's minimum 24-hour export interval.

## Credential storage and recovery

Eddo stores encrypted refresh tokens in the server-only user registry, outside user preferences.
Back up the registry and encryption key separately. Restoring ciphertext without its key loses access.
Existing backup jobs that include the registry also include its encrypted authorization fields.
Changing the key requires disconnecting and reconnecting affected accounts; key rotation is not automated.
Never inspect or log decrypted tokens during troubleshooting.
Configure reverse proxies and additional telemetry layers to redact callback query strings.
Eddo excludes callback URLs from request logs and redacts URL attributes on the active HTTP span.

**Disconnect** removes local credentials before requesting Google revocation. Archives remain unchanged.
If revocation fails, remove the app's access from your Google account's third-party connections.
Local credentials remain removed after a revocation failure.

Pending consent flows expire after ten minutes and do not survive web-api restarts.
Run initiation and callback on the same web-api instance; shared pending-state storage is not implemented.
Concurrent registry changes reject the connection save. Start another connection attempt from preferences.

## Implementation contract

See [YouTube history archive](../spec/youtube_history_archive.md) for storage identities and remaining delivery gates.

- [Google time-based access](https://developers.google.com/data-portability/user-guide/time-based)
- [Google OAuth scopes](https://developers.google.com/data-portability/user-guide/scopes)
