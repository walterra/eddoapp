import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from './use_auth';
import {
  connectYoutube,
  disconnectYoutube,
  fetchYoutubeStatus,
  type YoutubeConnectionStatus,
} from './youtube_connection_api';

interface YoutubeConnectionState {
  status?: YoutubeConnectionStatus;
  error?: string;
  busy: boolean;
}

export interface YoutubeConnectionControls extends YoutubeConnectionState {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  refresh(): Promise<void>;
}

/** Loads connection state and refreshes when returning from Google's consent tab. */
function useConnectionStatus(token: string | undefined) {
  const [state, setState] = useState<YoutubeConnectionState>({ busy: false });
  const generation = useRef(0);
  const refresh = useCallback(async (): Promise<void> => {
    if (!token) return;
    const requestId = ++generation.current;
    try {
      const status = await fetchYoutubeStatus(token);
      if (requestId === generation.current) setState({ status, busy: false });
    } catch (error) {
      if (requestId === generation.current)
        setState({
          busy: false,
          error: error instanceof Error ? error.message : 'Failed to load YouTube connection',
        });
    }
  }, [token]);
  useEffect(() => {
    setState({ busy: false });
    void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      generation.current++;
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  return { state, setState, refresh, generation };
}

/** Opens consent synchronously so popup blockers cannot discard the authorization flow. */
export function useYoutubeConnection(): YoutubeConnectionControls {
  const { authToken } = useAuth();
  const token = authToken?.token;
  const { state, setState, refresh, generation } = useConnectionStatus(token);
  const connect = async (): Promise<void> => {
    if (!token) return;
    const popup = window.open('about:blank', '_blank');
    if (!popup) {
      setState((current) => ({ ...current, error: 'Allow popups to connect Google.' }));
      return;
    }
    popup.opener = null;
    generation.current++;
    setState((current) => ({ ...current, busy: true, error: undefined }));
    try {
      popup.location.href = await connectYoutube(token);
      setState((current) => ({ ...current, busy: false }));
    } catch (error) {
      popup.close();
      setState((current) => ({
        ...current,
        busy: false,
        error: error instanceof Error ? error.message : 'Failed to connect Google',
      }));
    }
  };
  const disconnect = async (): Promise<void> => {
    if (!token) return;
    generation.current++;
    setState((current) => ({ ...current, busy: true, error: undefined }));
    try {
      await disconnectYoutube(token);
      await refresh();
    } catch (error) {
      await refresh();
      setState((current) => ({
        ...current,
        busy: false,
        error: error instanceof Error ? error.message : 'Failed to disconnect Google',
      }));
    }
  };
  return { ...state, connect, disconnect, refresh };
}
