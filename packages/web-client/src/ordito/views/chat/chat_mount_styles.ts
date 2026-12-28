/**
 * Stylesheet for the chat mount compositions (fullscreen page and docked
 * sidebar).
 *
 * The kit stylesheet (@orditojs/ui-components `uiStyles`) covers the
 * messageList, composer, and streamingIndicator (the oc-chat, oc-composer,
 * and oc-streaming classes). The mount chrome (page header, dock shell, session area, empty
 * hint) and the sidebar/thread view classes ship here, injected once,
 * keyed by element id (style_injection.ts pattern).
 */

/** Id of the injected <style> element; the idempotency key. */
export const CHAT_MOUNT_STYLE_ID = 'ordito-chat-mount-styles';

/** Chat mount stylesheet (layout for page chrome, sidebar, and thread view). */
const CHAT_MOUNT_CSS = `
.oc-chat-page { display: flex; flex-direction: column; height: 100%; width: 100%; min-height: 0; }
.oc-chat-page__header { display: flex; align-items: center; justify-content: space-between; gap: 8px; border-bottom: 1px solid var(--oc-color-border, #e5e7eb); padding: 8px 16px; }
.oc-chat-page__actions { display: flex; align-items: center; gap: 4px; }
.oc-chat-dock { display: flex; flex-direction: column; height: 100%; border-left: 1px solid var(--oc-color-border, #e5e7eb); background: var(--oc-color-bg, #fafafa); }
.oc-chat-dock__header { display: flex; align-items: center; justify-content: space-between; gap: 8px; border-bottom: 1px solid var(--oc-color-border, #e5e7eb); padding: 8px 12px; }
.oc-chat-dock__title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.875rem; font-weight: 600; margin: 0; }
.oc-chat-dock__list { min-height: 0; }
.oc-chat-dock .oc-chat-sidebar { width: 192px; min-width: 192px; }
.oc-chat-sidebar { display: flex; flex-direction: column; width: 280px; min-width: 280px; min-height: 0; border-right: 1px solid var(--oc-color-border, #e5e7eb); background: var(--oc-color-surface, #f5f5f5); }
.oc-chat-sidebar__header { padding: 12px 16px; border-bottom: 1px solid var(--oc-color-border, #e5e7eb); }
.oc-chat-sidebar__header h2 { margin: 0; font-size: 1rem; font-weight: 600; }
.oc-chat-sessions { display: flex; flex: 1; flex-direction: column; gap: 4px; overflow-y: auto; padding: 12px; }
.oc-chat-session { display: flex; align-items: center; gap: 4px; }
.oc-chat-session__select { display: flex; flex: 1; flex-direction: column; min-width: 0; border: none; border-radius: 8px; padding: 6px 8px; background: transparent; text-align: left; cursor: pointer; }
.oc-chat-session__select:hover { background: var(--oc-color-surface-hover, #ececec); }
.oc-chat-session__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.875rem; }
.oc-chat-session__state { font-size: 0.7rem; color: #737373; }
.oc-chat-sidebar__new { margin: 12px; }
.oc-chat-area { display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; }
.oc-chat-area__main { display: flex; flex: 1; flex-direction: column; min-width: 0; min-height: 0; }
.oc-chat-empty { display: flex; flex: 1; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 16px; text-align: center; color: #737373; }
.oc-chat-view { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.oc-chat-view__status { padding: 8px 16px; font-size: 0.875rem; color: #737373; }
.oc-chat-view__thread { display: flex; flex: 1; flex-direction: column; min-height: 0; }
.oc-chat-view__thread .oc-chat { flex: 1; min-height: 0; }
.oc-chat-view__msg { display: block; }
.oc-chat-view__thinking, .oc-chat-view__tool { font-size: 0.8rem; color: #737373; }
.oc-chat-view__thinking summary, .oc-chat-view__tool summary { cursor: pointer; }
.oc-chat-view__image { max-width: 240px; border-radius: 8px; }
`;

/** Whether the chat mount stylesheet is currently present. */
export function hasChatMountStyles(): boolean {
  return document.getElementById(CHAT_MOUNT_STYLE_ID) !== null;
}

/** Injects the chat mount stylesheet into <head> once; idempotent. */
export function ensureChatMountStyles(): void {
  if (hasChatMountStyles()) return;
  const style = document.createElement('style');
  style.id = CHAT_MOUNT_STYLE_ID;
  style.textContent = CHAT_MOUNT_CSS;
  document.head.append(style);
}
