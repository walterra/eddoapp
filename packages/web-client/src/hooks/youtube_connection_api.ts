import { createProjectedParser } from '@eddo/core-shared/validation/projected_parser';
import { bool, lit, obj, opt, str } from '@eddo/core-shared/validation/schema_parser';

import { createAuthHeaders } from './use_profile_api';

const statusParser = createProjectedParser(
  obj({
    configured: bool(),
    connected: bool(),
    expired: bool(),
    importsEnabled: lit(false),
    connectedAt: opt(str()),
    consentExpiresAt: opt(str()),
  }),
);
const authParser = createProjectedParser(obj({ authUrl: str() }));
const errorParser = createProjectedParser(obj({ error: str() }));
export type YoutubeConnectionStatus = ReturnType<typeof statusParser.parse>;

/** Requests account-scoped connection data without retaining credentials in the browser. */
async function request(token: string, path: string, method = 'GET'): Promise<unknown> {
  const response = await fetch(`/api/youtube/${path}`, {
    method,
    headers: createAuthHeaders(token),
    cache: 'no-store',
  });
  const body: unknown = await response.json();
  if (!response.ok) {
    const error = errorParser.safeParse(body);
    throw new Error(error.success ? error.data.error : 'YouTube connection request failed');
  }
  return body;
}

/** Loads deployment and account connection status. */
export async function fetchYoutubeStatus(token: string): Promise<YoutubeConnectionStatus> {
  return statusParser.parse(await request(token, 'status'));
}

/** Starts isolated Google consent and validates its destination. */
export async function connectYoutube(token: string): Promise<string> {
  const { authUrl } = authParser.parse(await request(token, 'connect', 'POST'));
  const url = new URL(authUrl);
  if (url.origin !== 'https://accounts.google.com') throw new Error('Invalid Google consent URL');
  return url.toString();
}

/** Removes the server-side connection without deleting archived history. */
export async function disconnectYoutube(token: string): Promise<void> {
  await request(token, 'connection', 'DELETE');
}
