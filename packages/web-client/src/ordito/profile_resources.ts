/**
 * ordito resource port for the user profile.
 *
 * The profile is a single keyed resource ('profile'); mutations invalidate
 * the ["profile"] prefix on success so subscribers refetch. The preferences
 * stream writes profile payloads straight into the cache via updateResource
 * (see use_preferences_stream_helpers).
 */

import {
  invalidateResources,
  mutation,
  resourceKey,
  type Mutation,
  type Resource,
} from '@orditojs/core';

import { getAuthToken } from '../api/http';
import {
  changePasswordApi,
  createAuthHeaders,
  emailResyncApi,
  fetchProfileApi,
  githubResyncApi,
  linkTelegramApi,
  rssResyncApi,
  unlinkTelegramApi,
  updatePreferencesApi,
  updateProfileApi,
  type EmailResyncResponse,
  type RssResyncResponse,
} from '../hooks/use_profile_api';
import type {
  ChangePasswordData,
  GithubResyncResponse,
  UpdatePreferencesData,
  UpdatePreferencesResponse,
  UpdateProfileData,
  UserProfile,
} from '../hooks/use_profile_types';
import { trackedResource } from './tracked_resource';

/** Serialized resource key for the profile. */
export function profileKey(): string {
  return resourceKey('profile');
}

/** Builds auth headers for the current token; throws when logged out. */
function requireAuthHeaders(): HeadersInit {
  const token = getAuthToken();
  if (!token) throw new Error('No authentication token available');
  return createAuthHeaders(token);
}

/**
 * Fetches the current user's profile as a keyed resource.
 *
 * @return the profile resource
 */
export function profileResource(): Resource<UserProfile> {
  return trackedResource<UserProfile>(
    async (signal) => {
      void signal;
      return fetchProfileApi(requireAuthHeaders());
    },
    { key: profileKey() },
  );
}

/** Invalidates the profile cache after a successful mutation. */
function invalidateProfile(): void {
  invalidateResources(['profile']);
}

/** Mutation that updates the profile document then invalidates it. */
export function updateProfileMutation(): Mutation<UpdateProfileData, UserProfile> {
  return mutation(
    async (data: UpdateProfileData) => {
      const result = await updateProfileApi(requireAuthHeaders(), data);
      invalidateProfile();
      return result;
    },
    { key: 'profile:update' },
  );
}

/** Mutation that changes the account password. */
export function changePasswordMutation(): Mutation<ChangePasswordData, void> {
  return mutation(
    async (data: ChangePasswordData) => changePasswordApi(requireAuthHeaders(), data),
    { key: 'profile:change-password' },
  );
}

/** Mutation that links a Telegram id then invalidates the profile. */
export function linkTelegramMutation(): Mutation<number, void> {
  return mutation(
    async (telegramId: number) => {
      await linkTelegramApi(requireAuthHeaders(), telegramId);
      invalidateProfile();
    },
    { key: 'profile:link-telegram' },
  );
}

/** Mutation that unlinks Telegram then invalidates the profile. */
export function unlinkTelegramMutation(): Mutation<void, void> {
  return mutation(
    async () => {
      await unlinkTelegramApi(requireAuthHeaders());
      invalidateProfile();
    },
    { key: 'profile:unlink-telegram' },
  );
}

/** Mutation that updates preferences then invalidates the profile. */
export function updatePreferencesMutation(): Mutation<
  UpdatePreferencesData,
  UpdatePreferencesResponse
> {
  return mutation(
    async (data: UpdatePreferencesData) => {
      const result = await updatePreferencesApi(requireAuthHeaders(), data);
      invalidateProfile();
      return result;
    },
    { key: 'profile:update-preferences' },
  );
}

/** Mutation that triggers the GitHub resync then invalidates the profile. */
export function githubResyncMutation(): Mutation<void, GithubResyncResponse> {
  return mutation(
    async () => {
      const result = await githubResyncApi(requireAuthHeaders());
      invalidateProfile();
      return result;
    },
    { key: 'profile:github-resync' },
  );
}

/** Mutation that triggers the RSS resync then invalidates the profile. */
export function rssResyncMutation(): Mutation<void, RssResyncResponse> {
  return mutation(
    async () => {
      const result = await rssResyncApi(requireAuthHeaders());
      invalidateProfile();
      return result;
    },
    { key: 'profile:rss-resync' },
  );
}

/** Mutation that triggers the email resync then invalidates the profile. */
export function emailResyncMutation(): Mutation<void, EmailResyncResponse> {
  return mutation(
    async () => {
      const result = await emailResyncApi(requireAuthHeaders());
      invalidateProfile();
      return result;
    },
    { key: 'profile:email-resync' },
  );
}
