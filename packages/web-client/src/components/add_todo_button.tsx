/**
 * Add-todo trigger button that opens the ordito add-todo form popover
 * (`ordito/views/todo_form/todo_form_popover.ts`), replacing the React
 * `AddTodoPopover` trigger in the filter bar. The flyout and the graph's row
 * actions menu keep the React popover for parent-bound subtask creation.
 */
import { type FC, useCallback, useEffect, useRef } from 'react';

import { peekOrditoIslandSettings } from '../ordito/views/island_settings';
import {
  openTodoFormPopover,
  type TodoFormPopoverHandle,
} from '../ordito/views/todo_form/todo_form_popover';
import { AddTodoTrigger } from './add_todo_trigger';

interface AddTodoButtonProps {
  /** Whether the global "n" shortcut opens the popover (default: true). */
  enableKeyboardShortcut?: boolean;
}

/** Keyboard shortcut matcher mirroring the React popover's "n" binding. */
const isPlainNPress = (event: KeyboardEvent): boolean => {
  const target = event.target as HTMLElement;
  const isTyping =
    target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
  if (isTyping) return false;
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  return event.key.toLowerCase() === 'n';
};

export const AddTodoButton: FC<AddTodoButtonProps> = ({ enableKeyboardShortcut = true }) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<TodoFormPopoverHandle | null>(null);

  const setButtonRef = useCallback((node: HTMLButtonElement | null): void => {
    buttonRef.current = node;
  }, []);

  const closePopover = useCallback((): void => {
    popoverRef.current?.close();
    popoverRef.current = null;
  }, []);

  const openPopover = useCallback((): void => {
    const anchor = buttonRef.current;
    if (anchor === null) return;
    if (popoverRef.current?.open === true) {
      closePopover();
      return;
    }
    const timeZone = peekOrditoIslandSettings()?.timeZone;
    popoverRef.current = openTodoFormPopover({
      anchor,
      ...(timeZone !== undefined ? { timeZone } : {}),
      onClose: () => {
        popoverRef.current = null;
      },
    });
  }, [closePopover]);

  useEffect(
    () => () => {
      closePopover();
    },
    [closePopover],
  );

  useEffect(() => {
    if (!enableKeyboardShortcut) return undefined;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (!isPlainNPress(event)) return;
      event.preventDefault();
      openPopover();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [enableKeyboardShortcut, openPopover]);

  return <AddTodoTrigger onClick={openPopover} setReferenceRef={setButtonRef} variant="button" />;
};
