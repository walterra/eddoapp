import { createProjectedParser } from '@eddo/core-shared/validation/projected_parser';
import { num, obj, opt, str } from '@eddo/core-shared/validation/schema_parser';
import { dataportability, type dataportability_v1 } from '@googleapis/dataportability';
import { OAuth2Client } from 'google-auth-library';

export const YOUTUBE_ACTIVITY_SCOPE =
  'https://www.googleapis.com/auth/dataportability.myactivity.youtube';

export interface YoutubeGoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface YoutubeGrant {
  refreshToken: string;
  consentExpiresAt?: string;
}

export interface YoutubeGoogleClient {
  authorizationUrl(state: string, challenge: string): string;
  exchange(code: string, verifier: string): Promise<YoutubeGrant>;
  revoke(refreshToken: string): Promise<void>;
  archives(refreshToken: string): dataportability_v1.Dataportability;
}

const grantParser = createProjectedParser(
  obj({
    refresh_token: str({ minLength: 1 }),
    scope: str({ minLength: 1 }),
    refresh_token_expires_in: opt(num({ exclusiveMinimum: 0 })),
  }),
);

/** Validates scope grants and preserves the provider-reported consent expiry. */
export function parseYoutubeGrant(tokens: unknown): YoutubeGrant {
  const grant = grantParser.parse(tokens);
  const scopes = grant.scope.split(/\s+/);
  if (
    !scopes.includes(YOUTUBE_ACTIVITY_SCOPE) ||
    scopes.some((scope) => !scope.startsWith('https://www.googleapis.com/auth/dataportability.'))
  ) {
    throw new Error('YouTube history authorization was not granted');
  }
  return {
    refreshToken: grant.refresh_token,
    ...(grant.refresh_token_expires_in
      ? {
          consentExpiresAt: new Date(
            Date.now() + grant.refresh_token_expires_in * 1000,
          ).toISOString(),
        }
      : {}),
  };
}

/** Builds an isolated Google client without Gmail, identity, or incremental-consent scopes. */
export function createYoutubeGoogleClient(config: YoutubeGoogleConfig): YoutubeGoogleClient {
  const newClient = (): OAuth2Client =>
    new OAuth2Client(config.clientId, config.clientSecret, config.redirectUri);
  return {
    authorizationUrl(state, challenge) {
      const url = new URL(
        newClient().generateAuthUrl({
          access_type: 'offline',
          prompt: 'consent',
          include_granted_scopes: false,
          scope: [YOUTUBE_ACTIVITY_SCOPE],
          state,
        }),
      );
      url.searchParams.set('code_challenge', challenge);
      url.searchParams.set('code_challenge_method', 'S256');
      return url.toString();
    },
    async exchange(code, verifier) {
      const { tokens } = await newClient().getToken({ code, codeVerifier: verifier });
      return parseYoutubeGrant(tokens);
    },
    async revoke(refreshToken) {
      // The SDK's revokeToken puts credentials in the URL; keep them out of HTTP traces.
      const response = await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: refreshToken }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error('Google authorization revocation failed');
    },
    archives(refreshToken) {
      const client = newClient();
      client.setCredentials({ refresh_token: refreshToken });
      return dataportability({ version: 'v1', auth: client });
    },
  };
}
