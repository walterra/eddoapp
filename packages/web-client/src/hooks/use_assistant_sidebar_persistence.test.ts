import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAssistantSidebar } from './use_assistant_sidebar';

const fixture = vi.hoisted(() => ({
  username: 'alice' as string | undefined,
  profileUsername: 'alice' as string | undefined,
  values: {} as Record<string, boolean | undefined>,
  update: vi.fn(),
}));
vi.mock('../ordito/views/auth/use_auth_state', () => ({
  useAuthState: () => ({ username: fixture.username }),
}));
vi.mock('./use_profile', () => ({
  useProfile: () => ({
    profile: fixture.profileUsername
      ? {
          username: fixture.profileUsername,
          preferences: { assistantSidebarOpen: fixture.values[fixture.profileUsername] },
        }
      : null,
    updatePreferences: fixture.update,
  }),
}));

beforeEach(() => {
  fixture.username = 'alice';
  fixture.profileUsername = 'alice';
  fixture.values = {};
  fixture.update.mockReset().mockImplementation(async (preferences) => {
    if (fixture.username) fixture.values[fixture.username] = preferences.assistantSidebarOpen;
    return { success: true };
  });
});

describe('persisted assistant visibility', () => {
  it('restores opening and closing after remount without saving on initialization', () => {
    let view = renderHook(() => useAssistantSidebar());
    expect(fixture.update).not.toHaveBeenCalled();
    act(() => view.result.current.toggle());
    expect(fixture.update).toHaveBeenLastCalledWith({ assistantSidebarOpen: true });
    view.unmount();
    view = renderHook(() => useAssistantSidebar());
    expect(view.result.current.isOpen).toBe(true);
    act(() => view.result.current.close());
    expect(fixture.update).toHaveBeenLastCalledWith({ assistantSidebarOpen: false });
    view.unmount();
    view = renderHook(() => useAssistantSidebar());
    expect(view.result.current.isOpen).toBe(false);
    view.unmount();
  });

  it('waits for the current account profile without leaking stale account visibility', () => {
    fixture.values.alice = true;
    const view = renderHook(() => useAssistantSidebar());
    expect(view.result.current.isOpen).toBe(true);
    fixture.username = 'bob';
    view.rerender();
    expect(view.result.current.isOpen).toBe(false);
    fixture.profileUsername = 'bob';
    view.rerender();
    expect(view.result.current.isOpen).toBe(false);
    fixture.username = 'alice';
    view.rerender();
    expect(view.result.current.isOpen).toBe(false);
    fixture.profileUsername = 'alice';
    view.rerender();
    expect(view.result.current.isOpen).toBe(true);
    fixture.username = undefined;
    view.rerender();
    expect(view.result.current.isOpen).toBe(false);
    expect(fixture.update).not.toHaveBeenCalled();
    view.unmount();
  });
});
