import { createUserRegistry, getUserRegistryDatabaseConfig, type Env } from '@eddo/core-server';
import type { UserRegistryEntry } from '@eddo/core-shared';
import nano from 'nano';

import {
  connectionError,
  createYoutubeConnectionService,
  type ConnectionDependencies,
  type YoutubeConnectionService,
} from './connection_service';
import { createYoutubeGoogleClient, type YoutubeGoogleConfig } from './google_client';
import { createTokenCipher } from './token_cipher';

/** Allows HTTPS callbacks, plus loopback HTTP during development. */
function allowedTransport(url: URL, environment: string): boolean {
  if (url.protocol === 'https:') return true;
  return (
    environment !== 'production' &&
    url.protocol === 'http:' &&
    ['localhost', '127.0.0.1'].includes(url.hostname)
  );
}

/** Validates a fixed callback URL without trusting request headers. */
export function googleConfig(env: Env): YoutubeGoogleConfig | undefined {
  const {
    YOUTUBE_GOOGLE_CLIENT_ID: clientId,
    YOUTUBE_GOOGLE_CLIENT_SECRET: clientSecret,
    YOUTUBE_GOOGLE_REDIRECT_URI: redirectUri,
  } = env;
  if (!clientId || !clientSecret || !redirectUri) return undefined;
  const url = new URL(redirectUri);
  if (
    !allowedTransport(url, env.NODE_ENV) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/api/youtube/oauth/callback'
  ) {
    throw new Error('Invalid YouTube OAuth redirect URI');
  }
  return { clientId, clientSecret, redirectUri };
}

/** Wires encrypted credentials into the server-only registry with revision checks. */
export function createYoutubeConnectionRuntime(env: Env): YoutubeConnectionService {
  const registry = createUserRegistry(env.COUCHDB_URL, env);
  const database = nano(env.COUCHDB_URL).db.use<UserRegistryEntry>(
    getUserRegistryDatabaseConfig(env).dbName,
  );
  const deps: ConnectionDependencies = {
    findUser: (username) => registry.findByUsername(username),
    async save(user, connection) {
      try {
        await database.insert({
          ...user,
          youtubeHistoryOAuth: connection,
          updated_at: new Date().toISOString(),
        });
      } catch (error) {
        if (
          error &&
          typeof error === 'object' &&
          'statusCode' in error &&
          error.statusCode === 409
        ) {
          throw connectionError(409, 'Account changed. Retry from preferences.');
        }
        throw error;
      }
    },
  };
  const config = googleConfig(env);
  if (config && env.YOUTUBE_TOKEN_ENCRYPTION_KEY) {
    deps.google = createYoutubeGoogleClient(config);
    deps.cipher = createTokenCipher(env.YOUTUBE_TOKEN_ENCRYPTION_KEY);
  }
  return createYoutubeConnectionService(deps);
}
