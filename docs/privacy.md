# Eddo YouTube History Privacy Policy

Eddo is open-source software designed to be self-hosted. The project maintainers do not offer Eddo as a hosted service.

This policy covers the optional YouTube History integration in Eddo. It does not cover the separate Gmail integration.

## Data Eddo accesses and uses

When you connect Google, Eddo requests the Google Data Portability permission for YouTube activity. Eddo uses your authorization to manage the connection and show its status and expiration. An instance operator can also use it to request and download a YouTube activity archive from Google for preview. Eddo saves preview archives in a local directory selected by the operator. Connecting does not import history or start a scheduled sync.

An Eddo instance operator can import a Google Takeout archive you provide. The importer reads your watch history and checks the exported channel ID against the selected channel. It uses video identifiers, titles, URLs, channel information, and watch timestamps to create a searchable personal history in Eddo and avoid duplicate entries. The importer does not download videos or request transcripts.

## Storage and protection

Eddo stores an encrypted Google refresh token in its server-only account registry. Eddo stores imported watch events, related todo entries, and a compressed copy of the source watch-history file in your account database. Instance backups can contain these records and the encrypted authorization data. The instance operator manages access, storage, backups, and deletion. The YouTube History integration does not send credentials or imported watch history to the project maintainers. The separate data flows to Google and Jina are described below.

## Sharing

The YouTube History integration does not sell Google user data or use it for advertising. Eddo communicates with Google to authorize and revoke access. Manual import does not send your archive to Google or to an AI provider.

If your operator separately enables and runs optional publisher-metadata enrichment, Eddo sends public video URLs to Jina Reader to retrieve descriptions and chapter links. A requested URL identifies a video selected from your archive. Eddo does not send Jina your Google credentials, watch timestamps, or source archive. The enrichment feature does not generate AI summaries.

Eddo's use and transfer of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

## Retention, revocation, and deletion

Use **Preferences → External Integrations → YouTube History → Disconnect** to remove Eddo's stored Google authorization and request revocation from Google. You can also revoke access in [your Google Account connections](https://myaccount.google.com/connections).

Disconnecting does not delete imported history. Deleting a video’s todo does not remove the underlying watch-event records or source archive. Eddo does not automatically expire these imports. Contact your instance operator to request deletion of imported records and source files. Backup copies remain subject to the operator's backup retention schedule. Delete any original Takeout downloads separately. The instance operator can remove preview archives by deleting the local preview directory.

## Contact and changes

Contact your Eddo instance operator for privacy questions or data requests. For questions about this policy, see the [Eddo project on GitHub](https://github.com/walterra/eddoapp). Do not post personal data or archives in public issues.

Changes to how the integration handles Google user data will be described on this page.
