/**
 * App-shell header: logo, search trigger, and the sidebar/account controls.
 *
 * Port of the React todos_view Header (same markup and tailwind classes):
 * Eddo logo, search popover trigger, assistant toggle (durable sidebar
 * singleton), chat toggle (shell chat state), activity toggle (audit
 * sidebar singleton), profile, and logout (auth singleton). Toggle buttons
 * reflect their open state through computed attribute bindings.
 */

import { computed, html, type Computed, type TemplateResult } from '@orditojs/core';

import { auditSidebar } from '../audit/audit_sidebar_state';
import { authState } from '../auth/auth_state';
import { durableSidebar } from '../durable_sidebar/durable_sidebar_state';
import { flyout } from '../flyout/flyout_state';
import { iconTemplate, type IconName } from './icons';
import { searchTrigger, wireSearchShortcut, type SearchPopoverDeps } from './search_control';
import { shellState } from './shell_state';

/** The Eddo ASCII logo (React parity: EddoLogo). */
const EDDO_LOGO = '   ┓ ┓\n┏┓┏┫┏┫┏┓\n┗ ┗┻┗┻┗┛';

/** Options for one header icon button. */
interface IconButtonOptions {
  readonly icon: IconName;
  readonly label: Computed<string>;
  readonly isActive: Computed<boolean>;
  readonly controls?: string;
  readonly onClick: () => void;
}

/** Builds one square icon button (React parity: IconButton). */
function iconButton(options: IconButtonOptions): TemplateResult {
  const baseClass =
    'flex h-8 w-8 items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-400';
  return html`<button
    type="button"
    aria-label=${options.label}
    title=${options.label}
    aria-controls=${options.controls === undefined ? undefined : options.controls}
    aria-expanded=${computed(() => (options.controls === undefined ? undefined : String(options.isActive())))}
    class=${computed(() =>
      options.isActive()
        ? `${baseClass} bg-neutral-200 dark:bg-neutral-700`
        : `${baseClass} hover:bg-neutral-100 dark:hover:bg-neutral-700`,
    )}
    onclick=${options.onClick}
  >
    ${iconTemplate(options.icon)}
  </button>`;
}

/** The header toggle for the ordito durable assistant sidebar. */
function assistantToggle(): TemplateResult {
  return iconButton({
    icon: 'sparkles',
    label: computed(() => (durableSidebar.open() ? 'Hide assistant' : 'Show assistant')),
    isActive: computed(() => durableSidebar.open()),
    controls: 'shared-assistant-sidebar',
    onClick: (): void => durableSidebar.toggle(),
  });
}

/** The header toggle for the chat sidebar dock. */
function chatToggle(): TemplateResult {
  return iconButton({
    icon: 'chat',
    label: computed(() => (shellState.chatSidebarOpen() ? 'Hide chat sidebar' : 'Show chat')),
    isActive: computed(() => shellState.chatSidebarOpen()),
    onClick: (): void => shellState.toggleChatSidebar(),
  });
}

/** The header toggle for the audit (activity) sidebar. */
function activityToggle(): TemplateResult {
  return iconButton({
    icon: 'clipboard',
    label: computed(() => (auditSidebar.expanded() ? 'Hide activity log' : 'Show activity log')),
    isActive: computed(() => auditSidebar.expanded()),
    onClick: (): void => auditSidebar.toggle(),
  });
}

/** Builds the header template bound to the module singletons. */
export function headerTemplate(): TemplateResult {
  const searchDeps: SearchPopoverDeps = {
    onSelectTodo: (todoId: string): void => flyout.openTodoById(todoId),
  };
  return html`<div class="mb-2 flex flex-wrap items-center justify-between gap-2">
    <div>
      <h1 class="sr-only">Eddo</h1>
      <pre aria-label="Eddo logo" class="m-0 p-0 font-mono text-sm leading-tight" role="img">
${EDDO_LOGO}</pre>
    </div>
    <div class="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1">
      ${searchTrigger(searchDeps)} ${assistantToggle()} ${chatToggle()} ${activityToggle()}
      ${iconButton({
        icon: 'user',
        label: computed(() => 'Profile'),
        isActive: computed(() => false),
        onClick: (): void => shellState.showView('profile'),
      })}
      ${iconButton({
        icon: 'logout',
        label: computed(() => 'Logout'),
        isActive: computed(() => false),
        onClick: (): void => authState.logout(),
      })}
    </div>
  </div>`;
}

/**
 * Wires the ⌘K shortcut for the header's search trigger.
 *
 * @param getAnchor resolver for the trigger element inside the mounted shell
 * @return disposer removing the listener
 */
export function wireHeaderShortcut(getAnchor: () => Element | null): () => void {
  return wireSearchShortcut(getAnchor, {
    onSelectTodo: (todoId: string): void => flyout.openTodoById(todoId),
  });
}
