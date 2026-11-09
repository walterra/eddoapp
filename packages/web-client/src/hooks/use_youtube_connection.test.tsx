import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useYoutubeConnection } from './use_youtube_connection';
import {
  connectYoutube,
  disconnectYoutube,
  fetchYoutubeStatus,
  type YoutubeConnectionStatus,
} from './youtube_connection_api';

vi.mock('./use_auth', () => ({ useAuth: () => ({ authToken: { token: 'eddo-token' } }) }));
vi.mock('./youtube_connection_api', () => ({
  connectYoutube: vi.fn(),
  disconnectYoutube: vi.fn(),
  fetchYoutubeStatus: vi.fn(),
}));

const disconnected: YoutubeConnectionStatus = {
  configured: true,
  connected: false,
  expired: false,
  importsEnabled: false,
};

beforeEach(() => {
  vi.mocked(fetchYoutubeStatus).mockResolvedValue(disconnected);
  vi.mocked(disconnectYoutube).mockResolvedValue();
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe('YouTube connection controls', () => {
  it('loads status and refreshes after returning from Google consent', async () => {
    const { result } = renderHook(useYoutubeConnection);
    await waitFor(() => expect(result.current.status?.connected).toBe(false));
    vi.mocked(fetchYoutubeStatus).mockResolvedValue({ ...disconnected, connected: true });
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(result.current.status?.connected).toBe(true));
  });

  it('reports popup blocking without starting an OAuth flow', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const { result } = renderHook(useYoutubeConnection);
    await waitFor(() => expect(result.current.status).toBeDefined());
    await act(() => result.current.connect());
    expect(result.current.error).toContain('Allow popups');
    expect(connectYoutube).not.toHaveBeenCalled();
  });

  it('opens a consent tab synchronously and severs its opener', async () => {
    const popup = { location: { href: 'about:blank' }, opener: {}, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    vi.mocked(connectYoutube).mockResolvedValue('https://accounts.google.com/consent');
    const { result } = renderHook(useYoutubeConnection);
    await waitFor(() => expect(result.current.status).toBeDefined());
    await act(() => result.current.connect());
    expect(popup.location.href).toBe('https://accounts.google.com/consent');
    expect(popup.opener).toBeNull();
    expect(result.current.busy).toBe(false);
  });

  it('closes failed consent tabs and displays the error', async () => {
    const popup = { location: { href: 'about:blank' }, opener: {}, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    vi.mocked(connectYoutube).mockRejectedValue(new Error('Not configured'));
    const { result } = renderHook(useYoutubeConnection);
    await waitFor(() => expect(result.current.status).toBeDefined());
    await act(() => result.current.connect());
    expect(popup.close).toHaveBeenCalledOnce();
    expect(result.current.error).toBe('Not configured');
  });

  it('refreshes local status after a failed Google revocation', async () => {
    vi.mocked(disconnectYoutube).mockRejectedValue(
      new Error('Disconnected locally; revocation failed'),
    );
    const { result } = renderHook(useYoutubeConnection);
    await waitFor(() => expect(result.current.status).toBeDefined());
    await act(() => result.current.disconnect());
    expect(result.current.status?.connected).toBe(false);
    expect(result.current.error).toContain('revocation failed');
    expect(result.current.busy).toBe(false);
  });

  it('reports status failures', async () => {
    vi.mocked(fetchYoutubeStatus).mockRejectedValue(new Error('Unavailable'));
    const { result } = renderHook(useYoutubeConnection);
    await waitFor(() => expect(result.current.error).toBe('Unavailable'));
  });
});
