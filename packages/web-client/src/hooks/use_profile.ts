/**
 * Hook for managing user profile data and mutations, backed by the ordito
 * profileResource. Mutations invalidate the ["profile"] resource prefix on
 * success; the preferences stream writes profile payloads into the same
 * cache entry (see use_preferences_stream_helpers).
 */

import { useMemo } from 'react';

import {
  changePasswordMutation,
  emailResyncMutation,
  githubResyncMutation,
  linkTelegramMutation,
  profileResource,
  rssResyncMutation,
  unlinkTelegramMutation,
  updatePreferencesMutation,
  updateProfileMutation,
} from '../ordito/profile_resources';
import { useAuthState } from '../ordito/views/auth/use_auth_state';
import { type ReactMutationCompat, useReactMutation } from './use_mutation_compat';
import { type EmailResyncResponse, type RssResyncResponse } from './use_profile_api';
import type {
  ChangePasswordData,
  GithubResyncResponse,
  ProfileResult,
  UpdatePreferencesData,
  UpdatePreferencesResponse,
  UpdateProfileData,
  UserProfile,
} from './use_profile_types';
import { useResourceResult } from './use_resource_result';

export type {
  ProfileResult,
  UpdatePreferencesData,
  UserPreferences,
  UserProfile,
} from './use_profile_types';

/** Raw profile mutation surface returned by useProfile(). */
export interface ProfileMutations {
  updateProfile: ReactMutationCompat<UpdateProfileData, UserProfile>;
  changePassword: ReactMutationCompat<ChangePasswordData, void>;
  linkTelegram: ReactMutationCompat<number, void>;
  unlinkTelegram: ReactMutationCompat<void, void>;
  preferences: ReactMutationCompat<UpdatePreferencesData, UpdatePreferencesResponse>;
  githubResync: ReactMutationCompat<void, GithubResyncResponse>;
  rssResync: ReactMutationCompat<void, RssResyncResponse>;
  emailResync: ReactMutationCompat<void, EmailResyncResponse>;
}

/** Runs a profile mutation behind the auth check, mapping failures to ProfileResult. */
async function runWithAuth(
  authToken: string | undefined,
  run: () => Promise<unknown>,
): Promise<ProfileResult> {
  if (!authToken) return { success: false, error: 'No authentication token' };
  try {
    await run();
    return { success: true };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}

/** Creates the profile mutation set from the ordito profile mutations. */
function useProfileMutations(): ProfileMutations {
  return {
    updateProfile: useReactMutation<UpdateProfileData, UserProfile>(
      useMemo(() => updateProfileMutation(), []),
    ),
    changePassword: useReactMutation<ChangePasswordData, void>(
      useMemo(() => changePasswordMutation(), []),
    ),
    linkTelegram: useReactMutation<number, void>(useMemo(() => linkTelegramMutation(), [])),
    unlinkTelegram: useReactMutation<void, void>(useMemo(() => unlinkTelegramMutation(), [])),
    preferences: useReactMutation<UpdatePreferencesData, UpdatePreferencesResponse>(
      useMemo(() => updatePreferencesMutation(), []),
    ),
    githubResync: useReactMutation<void, GithubResyncResponse>(
      useMemo(() => githubResyncMutation(), []),
    ),
    rssResync: useReactMutation<void, RssResyncResponse>(useMemo(() => rssResyncMutation(), [])),
    emailResync: useReactMutation<void, EmailResyncResponse>(
      useMemo(() => emailResyncMutation(), []),
    ),
  };
}

/** Hook for managing user profile data and mutations */
export const useProfile = () => {
  const { authToken } = useAuthState();
  const token = authToken?.token;

  const profileSource = useMemo(() => profileResource(), []);
  const profileQuery = useResourceResult<UserProfile>(profileSource, !!token);

  const mutations = useProfileMutations();

  const isLoading =
    profileQuery.isLoading || Object.values(mutations).some((mutation) => mutation.isPending);

  const clearError = () => {
    Object.values(mutations).forEach((mutation) => mutation.reset());
  };

  const fetchProfile = async (): Promise<ProfileResult> => {
    try {
      await profileQuery.refetch();
      return { success: true };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  };

  return {
    profile: profileQuery.data ?? null,
    isLoading,
    error: profileQuery.error instanceof Error ? profileQuery.error.message : null,
    authToken: token ?? null,
    fetchProfile,
    updateProfile: (data: UpdateProfileData) =>
      runWithAuth(token, () => mutations.updateProfile.mutateAsync(data)),
    changePassword: (data: ChangePasswordData) =>
      runWithAuth(token, () => mutations.changePassword.mutateAsync(data)),
    linkTelegram: (id: number) => runWithAuth(token, () => mutations.linkTelegram.mutateAsync(id)),
    unlinkTelegram: () => runWithAuth(token, () => mutations.unlinkTelegram.mutateAsync()),
    updatePreferences: (data: UpdatePreferencesData) =>
      runWithAuth(token, () => mutations.preferences.mutateAsync(data)),
    clearError,
    mutations,
  };
};
