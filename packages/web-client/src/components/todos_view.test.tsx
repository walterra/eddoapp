import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TodosView, type TodosViewProps } from './todos_view';

vi.mock('../ordito/views/audit/audit_sidebar', () => ({
  mountAuditSidebar: (slot: HTMLElement) => {
    slot.textContent = 'Activity sidebar';
    return () => undefined;
  },
}));
vi.mock('./health_indicator_popover', () => ({ HealthIndicatorPopover: () => null }));
vi.mock('./search_popover', () => ({ SearchPopover: () => null }));
vi.mock('../ordito/views/chat/mount_chat_sidebar', () => ({
  mountChatSidebar: (slot: HTMLElement) => {
    slot.textContent = 'Chat sidebar';
    return () => undefined;
  },
}));
vi.mock('../ordito/views/durable_sidebar/durable_sidebar', async () => {
  const { effect } = await import('@orditojs/core');
  const { durableSidebar } = await import('../ordito/views/durable_sidebar/durable_sidebar_state');
  return {
    // Mirrors the real bridge: renders nothing while the singleton is closed.
    mountDurableSidebar: (slot: HTMLElement) => {
      slot.textContent = '';
      const stop = effect(() => {
        slot.textContent = durableSidebar.open() ? 'Shared assistant panel' : '';
      });
      return () => {
        stop.dispose();
        slot.textContent = '';
      };
    },
  };
});

afterEach(async () => {
  cleanup();
  vi.clearAllMocks();
  const { durableSidebar } = await import('../ordito/views/durable_sidebar/durable_sidebar_state');
  durableSidebar.close();
});

function props(): TodosViewProps {
  return {
    children: <div>Todos stay mounted</div>,
    isAuthenticated: true,
    logout: vi.fn(),
    onShowChat: vi.fn(),
    onShowProfile: vi.fn(),
    activitySidebar: { isOpen: true, toggle: vi.fn(), setOpen: vi.fn() },
    chatSidebar: {
      isOpen: false,
      selectedSessionId: null,
      setOpen: vi.fn(),
      setSession: vi.fn(),
      open: vi.fn(),
      close: vi.fn(),
    },
    onExpandChat: vi.fn(),
    onSelectTodo: vi.fn(),
  };
}

describe('main app assistant sidebar integration', () => {
  it('keeps assistant visibility separate from activity and sandbox controls', async () => {
    const options = props();
    render(<TodosView {...options} />);
    const toggle = screen.getByRole('button', { name: 'Show assistant' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Shared assistant panel')).toBeNull();
    fireEvent.click(toggle);
    expect(
      screen.getByRole('button', { name: 'Hide assistant' }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(await screen.findByText('Shared assistant panel')).toBeTruthy();
    expect(screen.getByText('Activity sidebar')).toBeTruthy();
    expect(screen.getByText('Todos stay mounted')).toBeTruthy();
    expect(options.onShowChat).not.toHaveBeenCalled();
    expect(options.activitySidebar.toggle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Hide assistant' }));
    await vi.waitFor(() => {
      expect(screen.queryByText('Shared assistant panel')).toBeNull();
    });
  });
});
