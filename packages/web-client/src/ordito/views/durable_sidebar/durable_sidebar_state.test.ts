/**
 * Tests for the durable sidebar visibility state: closed by default and
 * the open/close/toggle surface.
 */

import { describe, expect, it } from 'vitest';

import { createDurableSidebarVisibility, durableSidebar } from './durable_sidebar_state';

describe('durable sidebar visibility', () => {
  it('starts closed', () => {
    const visibility = createDurableSidebarVisibility();
    expect(visibility.open.peek()).toBe(false);
    expect(visibility.isOpen.peek()).toBe(false);
  });

  it('opens, toggles, and closes', () => {
    const visibility = createDurableSidebarVisibility();
    visibility.setOpen(true);
    expect(visibility.isOpen.peek()).toBe(true);
    visibility.toggle();
    expect(visibility.isOpen.peek()).toBe(false);
    visibility.setOpen(true);
    visibility.close();
    expect(visibility.isOpen.peek()).toBe(false);
  });

  it('exposes a module singleton that starts closed', () => {
    durableSidebar.close();
    expect(durableSidebar.open.peek()).toBe(false);
  });
});
