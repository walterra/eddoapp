import { useCallback, useEffect, useState } from 'react';
import { useAuthState } from '../ordito/views/auth/use_auth_state';
import { useProfile } from './use_profile';

interface AssistantVisibility {
  username?: string;
  open: boolean;
}
export interface AssistantSidebarState {
  isOpen: boolean;
  toggle: () => void;
  close: () => void;
}

/** Restores account-scoped assistant visibility with optimistic preference updates. */
export function useAssistantSidebar(): AssistantSidebarState {
  const { username } = useAuthState();
  const { profile, updatePreferences } = useProfile();
  const savedOpen =
    profile?.username === username && Boolean(profile?.preferences.assistantSidebarOpen);
  const [state, setState] = useState<AssistantVisibility>({ username, open: savedOpen });
  useEffect(() => setState({ username, open: savedOpen }), [username, savedOpen]);
  const isOpen = Boolean(username && state.username === username && state.open);
  const setOpen = useCallback(
    (open: boolean) => {
      if (!username) return;
      setState({ username, open });
      void updatePreferences({ assistantSidebarOpen: open });
    },
    [username, updatePreferences],
  );
  return {
    isOpen,
    toggle: useCallback(() => setOpen(!isOpen), [isOpen, setOpen]),
    close: useCallback(() => setOpen(false), [setOpen]),
  };
}
