import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AddTodoButton } from './add_todo_button';

interface MockHandle {
  readonly open: boolean;
  close: () => void;
}

const openTodoFormPopover = vi.fn();
const peekOrditoIslandSettings = vi.fn();

vi.mock('../ordito/views/todo_form/todo_form_popover', () => ({
  openTodoFormPopover: (...args: unknown[]) => openTodoFormPopover(...args),
}));

vi.mock('../ordito/views/island_settings', () => ({
  peekOrditoIslandSettings: (...args: unknown[]) => peekOrditoIslandSettings(...args),
}));

/** Builds a handle whose open flag flips when closed. */
const makeHandle = (): MockHandle => {
  let open = true;
  return {
    get open(): boolean {
      return open;
    },
    close: () => {
      open = false;
    },
  };
};

beforeEach(() => {
  openTodoFormPopover.mockReset();
  peekOrditoIslandSettings.mockReset();
  peekOrditoIslandSettings.mockReturnValue({ timeZone: 'Europe/Berlin' });
  openTodoFormPopover.mockReturnValue(makeHandle());
});

afterEach(() => {
  cleanup();
});

describe('AddTodoButton', () => {
  it('renders the add-todo trigger', () => {
    render(<AddTodoButton />);
    expect(screen.getByRole('button', { name: 'Add todo' })).toBeDefined();
  });

  it('opens the ordito form popover anchored at the trigger', () => {
    render(<AddTodoButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Add todo' }));
    expect(openTodoFormPopover).toHaveBeenCalledTimes(1);
    const options = openTodoFormPopover.mock.calls[0]?.[0] as {
      anchor: Element;
      timeZone: string;
    };
    expect(options.anchor.tagName).toBe('BUTTON');
    expect(options.timeZone).toBe('Europe/Berlin');
  });

  it('closes the popover on a second click while open', () => {
    render(<AddTodoButton />);
    const button = screen.getByRole('button', { name: 'Add todo' });
    fireEvent.click(button);
    const handle = openTodoFormPopover.mock.results[0]?.value as MockHandle;
    fireEvent.click(button);
    expect(openTodoFormPopover).toHaveBeenCalledTimes(1);
    expect(handle.open).toBe(false);
  });

  it('opens on the n shortcut and stays closed when disabled', () => {
    const { unmount } = render(<AddTodoButton enableKeyboardShortcut={false} />);
    fireEvent.keyDown(document, { key: 'n' });
    expect(openTodoFormPopover).not.toHaveBeenCalled();
    unmount();

    render(<AddTodoButton />);
    fireEvent.keyDown(document, { key: 'n' });
    expect(openTodoFormPopover).toHaveBeenCalledTimes(1);
  });

  it('ignores the shortcut while typing in an input', () => {
    render(<AddTodoButton />);
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    fireEvent.keyDown(input, { key: 'n' });
    expect(openTodoFormPopover).not.toHaveBeenCalled();
    input.remove();
  });

  it('closes an open popover on unmount', () => {
    const { unmount } = render(<AddTodoButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Add todo' }));
    const handle = openTodoFormPopover.mock.results[0]?.value as MockHandle;
    unmount();
    expect(handle.open).toBe(false);
  });
});
