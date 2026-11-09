import { Button } from 'flowbite-react';

import {
  useYoutubeConnection,
  type YoutubeConnectionControls,
} from '../hooks/use_youtube_connection';
import type { YoutubeConnectionStatus } from '../hooks/youtube_connection_api';

/** Describes authorization separately from the unimplemented import scheduler. */
function connectionLabel(status?: YoutubeConnectionStatus): string {
  if (!status) return 'Loading connection status…';
  if (status.expired) return 'Google consent expired';
  return status.connected ? 'Google authorization connected' : 'Not connected';
}

interface ConnectionActionsProps {
  connection: YoutubeConnectionControls;
}

/** Offers consent renewal and local disconnection without exposing tokens. */
function ConnectionActions({ connection }: ConnectionActionsProps) {
  const { status, busy, connect, disconnect, refresh } = connection;
  return (
    <div className="flex flex-wrap gap-2">
      {status?.configured && (
        <Button color="blue" disabled={busy} onClick={connect} size="sm">
          {status.connected ? 'Renew Google access' : 'Connect Google'}
        </Button>
      )}
      {status?.connected && (
        <Button color="red" disabled={busy} onClick={disconnect} size="sm">
          Disconnect
        </Button>
      )}
      <Button color="gray" disabled={busy} onClick={refresh} size="sm">
        Refresh status
      </Button>
    </div>
  );
}

/** Displays YouTube authorization in External Integrations. */
export function YoutubeSection() {
  const connection = useYoutubeConnection();
  const { status, error } = connection;
  return (
    <section
      aria-label="YouTube History"
      className="space-y-3 rounded-lg border p-4 dark:border-neutral-700"
    >
      <div>
        <h3 className="font-medium text-neutral-900 dark:text-white">YouTube History</h3>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Authorize watch-history exports through Google Data Portability, separately from Gmail.
        </p>
      </div>
      <p aria-live="polite" className="text-sm text-neutral-600 dark:text-neutral-400">
        {connectionLabel(status)}
      </p>
      {status?.consentExpiresAt && (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Consent expires: {new Date(status.consentExpiresAt).toLocaleString()}
        </p>
      )}
      {status && !status.configured && (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Server setup required. Configure the YouTube Google OAuth client and token encryption key.
        </p>
      )}
      <p className="text-sm text-neutral-600 dark:text-neutral-400">
        Automatic imports and summaries are not enabled. Takeout metadata imports are available
        through the CLI. Connecting does not import videos. Google exports require regional
        eligibility and allow recurring requests at least 24 hours apart.
      </p>
      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        Choose 30 or 180 days of access in Google consent. Testing apps receive seven days.
        Disconnecting preserves existing archives.
      </p>
      {error && (
        <p className="text-sm text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
      <ConnectionActions connection={connection} />
    </section>
  );
}
