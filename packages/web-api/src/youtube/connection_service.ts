import type { UserRegistryEntry } from '@eddo/core-shared';
import { createHash, randomBytes } from 'node:crypto';

import type { YoutubeGoogleClient } from './google_client';
import type { TokenCipher } from './token_cipher';

type Connection = UserRegistryEntry['youtubeHistoryOAuth'];

export interface YoutubeConnectionStatus {
  configured: boolean;
  connected: boolean;
  connectedAt?: string;
  consentExpiresAt?: string;
  expired: boolean;
  importsEnabled: false;
}

export interface ConnectionDependencies {
  findUser(username: string): Promise<UserRegistryEntry | null>;
  save(user: UserRegistryEntry, connection: Connection): Promise<void>;
  google?: YoutubeGoogleClient;
  cipher?: TokenCipher;
  now?: () => number;
}

interface PendingConsent {
  username: string;
  userId: string;
  verifier: string;
  expiresAt: number;
  used?: boolean;
}

export interface YoutubeConnectionService {
  status(username: string): Promise<YoutubeConnectionStatus>;
  connect(username: string): Promise<string>;
  finish(state: string, browserState: string, code: string): Promise<void>;
  cancel(state: string, browserState: string): void;
  disconnect(username: string): Promise<void>;
}

export interface YoutubeConnectionError extends Error {
  status: 400 | 403 | 404 | 409 | 503;
  youtubeConnectionError: true;
}

/** Returns a bounded public error without provider response data. */
export function connectionError(
  status: YoutubeConnectionError['status'],
  message: string,
): YoutubeConnectionError {
  return Object.assign(new Error(message), { status, youtubeConnectionError: true as const });
}

/** Requires current account authorization before accessing credentials. */
async function activeUser(
  deps: ConnectionDependencies,
  username: string,
): Promise<UserRegistryEntry> {
  const user = await deps.findUser(username);
  if (!user) throw connectionError(404, 'Account not found');
  if (user.status !== 'active') throw connectionError(403, 'Account is not active');
  return user;
}

/** Requires complete deployment configuration before starting consent. */
function configured(deps: ConnectionDependencies): void {
  if (!deps.google || !deps.cipher) throw connectionError(503, 'YouTube OAuth is not configured');
}

/** Removes pending consents for an account, including in-flight exchanges. */
function clearAccount(pending: Map<string, PendingConsent>, username: string): void {
  for (const [state, consent] of pending) {
    if (consent.username === username) pending.delete(state);
  }
}

/** Starts a bounded, account-specific PKCE consent flow. */
async function beginConsent(
  deps: ConnectionDependencies,
  pending: Map<string, PendingConsent>,
  username: string,
): Promise<string> {
  configured(deps);
  const user = await activeUser(deps, username);
  const now = (deps.now ?? Date.now)();
  for (const [state, consent] of pending) {
    if (consent.expiresAt <= now) pending.delete(state);
  }
  clearAccount(pending, username);
  if (pending.size >= 1000) throw connectionError(503, 'Too many pending connections');
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  pending.set(state, { username, userId: user._id, verifier, expiresAt: now + 600_000 });
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return deps.google!.authorizationUrl(state, challenge);
}

/** Validates browser binding without consuming another browser's consent. */
function consentFor(
  pending: Map<string, PendingConsent>,
  state: string,
  browserState: string,
  now: number,
): PendingConsent {
  const consent = pending.get(state);
  if (!state || state !== browserState || !consent || consent.used || consent.expiresAt <= now) {
    throw connectionError(400, 'Connection expired. Return to preferences and try again.');
  }
  return consent;
}

/** Exchanges consent once and saves against the original account revision. */
async function finishConsent(
  deps: ConnectionDependencies,
  pending: Map<string, PendingConsent>,
  values: string[],
): Promise<void> {
  configured(deps);
  const [state, browserState, code] = values;
  const consent = consentFor(pending, state, browserState, (deps.now ?? Date.now)());
  consent.used = true;
  try {
    const user = await activeUser(deps, consent.username);
    if (user._id !== consent.userId) throw connectionError(403, 'Account changed');
    const grant = await deps.google!.exchange(code, consent.verifier);
    if (pending.get(state) !== consent || consent.expiresAt <= (deps.now ?? Date.now)()) {
      throw connectionError(409, 'Connection cancelled. Return to preferences and try again.');
    }
    pending.delete(state);
    await deps.save(user, {
      encryptedRefreshToken: deps.cipher!.encrypt(grant.refreshToken, user._id),
      connectedAt: new Date((deps.now ?? Date.now)()).toISOString(),
      consentExpiresAt: grant.consentExpiresAt,
    });
  } finally {
    if (pending.get(state) === consent) pending.delete(state);
  }
}

/** Disconnects locally before attempting Google revocation. */
async function disconnect(
  deps: ConnectionDependencies,
  pending: Map<string, PendingConsent>,
  username: string,
): Promise<void> {
  const user = await activeUser(deps, username);
  clearAccount(pending, username);
  await deps.save(user, null);
  if (!user.youtubeHistoryOAuth) return;
  if (!deps.google || !deps.cipher) {
    throw connectionError(
      503,
      'Disconnected locally. Google revocation is unavailable; remove access in your Google account.',
    );
  }
  try {
    const token = deps.cipher.decrypt(user.youtubeHistoryOAuth.encryptedRefreshToken, user._id);
    await deps.google.revoke(token);
  } catch {
    throw connectionError(
      503,
      'Disconnected locally. Google revocation failed; remove access in your Google account.',
    );
  }
}

/** Creates account-scoped connection operations; no history imports run yet. */
export function createYoutubeConnectionService(
  deps: ConnectionDependencies,
): YoutubeConnectionService {
  const pending = new Map<string, PendingConsent>();
  return {
    async status(username) {
      const user = await activeUser(deps, username);
      const connection = user.youtubeHistoryOAuth;
      const expired = Boolean(
        connection?.consentExpiresAt &&
        Date.parse(connection.consentExpiresAt) <= (deps.now ?? Date.now)(),
      );
      return {
        configured: Boolean(deps.google && deps.cipher),
        connected: Boolean(connection),
        expired,
        connectedAt: connection?.connectedAt,
        consentExpiresAt: connection?.consentExpiresAt,
        importsEnabled: false,
      };
    },
    connect: (username) => beginConsent(deps, pending, username),
    finish: (state, browserState, code) =>
      finishConsent(deps, pending, [state, browserState, code]),
    cancel(state, browserState) {
      consentFor(pending, state, browserState, (deps.now ?? Date.now)());
      pending.delete(state);
    },
    disconnect: (username) => disconnect(deps, pending, username),
  };
}
