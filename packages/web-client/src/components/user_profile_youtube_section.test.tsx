import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  useYoutubeConnection,
  type YoutubeConnectionControls,
} from '../hooks/use_youtube_connection';
import { YoutubeSection } from './user_profile_youtube_section';

vi.mock('../hooks/use_youtube_connection', () => ({ useYoutubeConnection: vi.fn() }));
afterEach(cleanup);

function controls(): YoutubeConnectionControls {
  return {
    status: { configured: true, connected: false, expired: false, importsEnabled: false },
    busy: false,
    connect: vi.fn(async () => undefined),
    disconnect: vi.fn(async () => undefined),
    refresh: vi.fn(async () => undefined),
  };
}

describe('YouTube external integration', () => {
  it('offers Google consent and distinguishes it from history imports', () => {
    const connection = controls();
    vi.mocked(useYoutubeConnection).mockReturnValue(connection);
    render(<YoutubeSection />);
    expect(screen.getByRole('region', { name: 'YouTube History' })).toBeTruthy();
    expect(screen.getByText(/Connecting does not import videos/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Connect Google' }));
    expect(connection.connect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull();
  });

  it('shows server configuration requirements without offering unusable consent', () => {
    const connection = controls();
    connection.status!.configured = false;
    vi.mocked(useYoutubeConnection).mockReturnValue(connection);
    render(<YoutubeSection />);
    expect(screen.getByText(/Server setup required/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull();
  });

  it('supports renewal and disconnect for expired connections', () => {
    const connection = controls();
    connection.status = {
      configured: true,
      connected: true,
      expired: true,
      importsEnabled: false,
      consentExpiresAt: '2026-11-01T00:00:00Z',
    };
    vi.mocked(useYoutubeConnection).mockReturnValue(connection);
    render(<YoutubeSection />);
    expect(screen.getByText('Google consent expired')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Renew Google access' }));
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(connection.connect).toHaveBeenCalledOnce();
    expect(connection.disconnect).toHaveBeenCalledOnce();
  });

  it('displays errors and disables actions during requests', () => {
    const connection = { ...controls(), busy: true, error: 'Connection failed' };
    vi.mocked(useYoutubeConnection).mockReturnValue(connection);
    render(<YoutubeSection />);
    expect(screen.getByRole('alert').textContent).toBe('Connection failed');
    expect(screen.getByRole('button', { name: 'Connect Google' }).hasAttribute('disabled')).toBe(
      true,
    );
  });
});
