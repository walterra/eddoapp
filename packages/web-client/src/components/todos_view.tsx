/**
 * Todos view wrapper component with header and sidebars.
 */
import { useEffect, useRef, type FC, type ReactNode } from 'react';
import {
  HiOutlineChat,
  HiOutlineClipboardList,
  HiOutlineLogout,
  HiOutlineSparkles,
  HiOutlineUser,
} from 'react-icons/hi';

import { mountAuditSidebar } from '../ordito/views/audit/audit_sidebar';
import { mountChatSidebar } from '../ordito/views/chat/mount_chat_sidebar';
import { mountDurableSidebar } from '../ordito/views/durable_sidebar/durable_sidebar';
import { durableSidebar } from '../ordito/views/durable_sidebar/durable_sidebar_state';
import { useOrditoSignal } from '../ordito_react';
import { SearchPopover } from './search_popover';

/** Activity sidebar state interface */
export interface ActivitySidebarState {
  isOpen: boolean;
  toggle: () => void;
  setOpen: (open: boolean) => void;
}

/** Chat sidebar state interface */
export interface ChatSidebarState {
  isOpen: boolean;
  selectedSessionId: string | null;
  setOpen: (open: boolean) => void;
  setSession: (sessionId: string | null) => void;
  open: (sessionId?: string) => void;
  close: () => void;
}

const EddoLogo: FC = () => (
  <pre aria-label="Eddo logo" className="m-0 p-0 font-mono text-sm leading-tight" role="img">
    {`   ┓ ┓
┏┓┏┫┏┫┏┓
┗ ┗┻┗┻┗┛`}
  </pre>
);

const IconButton: FC<{
  onClick: () => void;
  label: string;
  title: string;
  isActive?: boolean;
  controls?: string;
  expanded?: boolean;
  children: ReactNode;
}> = ({ onClick, label, title, isActive = false, controls, expanded, children }) => (
  <button
    aria-controls={controls}
    aria-expanded={expanded}
    aria-label={label}
    className={`flex h-8 w-8 items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-400 ${
      isActive
        ? 'bg-neutral-200 dark:bg-neutral-700'
        : 'hover:bg-neutral-100 dark:hover:bg-neutral-700'
    }`}
    onClick={onClick}
    title={title}
    type="button"
  >
    {children}
  </button>
);

interface HeaderProps {
  isAuthenticated: boolean;
  onShowChat: () => void;
  onShowProfile: () => void;
  onLogout: () => void;
  showAuditSidebar: boolean;
  onToggleAuditSidebar: () => void;
  showChatSidebar: boolean;
  onSelectTodo: (todoId: string) => void;
}

/** Header toggle for the ordito durable assistant sidebar. */
const AssistantToggle: FC = () => {
  const isOpen = useOrditoSignal(durableSidebar.open);
  return (
    <IconButton
      controls="shared-assistant-sidebar"
      expanded={isOpen}
      isActive={isOpen}
      label={isOpen ? 'Hide assistant' : 'Show assistant'}
      onClick={durableSidebar.toggle}
      title="Assistant — shared with Telegram"
    >
      <HiOutlineSparkles aria-hidden="true" className="h-5 w-5" />
    </IconButton>
  );
};

type AccountActionsProps = Pick<HeaderProps, 'onLogout' | 'onShowProfile'>;
const AccountActions: FC<AccountActionsProps> = ({ onLogout, onShowProfile }) => (
  <>
    <IconButton label="Profile" onClick={onShowProfile} title="Profile">
      <HiOutlineUser className="h-5 w-5" />
    </IconButton>
    <IconButton label="Logout" onClick={onLogout} title="Logout">
      <HiOutlineLogout className="h-5 w-5" />
    </IconButton>
  </>
);

/** Header with navigation buttons */
const Header: FC<HeaderProps> = ({
  isAuthenticated,
  onShowChat,
  onShowProfile,
  onLogout,
  showAuditSidebar,
  onToggleAuditSidebar,
  showChatSidebar,
  onSelectTodo,
}) => (
  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
    <div>
      <h1 className="sr-only">Eddo</h1>
      <EddoLogo />
    </div>
    <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1">
      {isAuthenticated && (
        <>
          <SearchPopover onSelectTodo={onSelectTodo} />
          <AssistantToggle />
          <IconButton
            isActive={showChatSidebar}
            label={showChatSidebar ? 'Hide chat sidebar' : 'Show chat'}
            onClick={onShowChat}
            title={showChatSidebar ? 'Hide chat sidebar' : 'Show chat'}
          >
            <HiOutlineChat className="h-5 w-5" />
          </IconButton>
          <IconButton
            isActive={showAuditSidebar}
            label={showAuditSidebar ? 'Hide activity log' : 'Show activity log'}
            onClick={onToggleAuditSidebar}
            title={showAuditSidebar ? 'Hide activity log' : 'Show activity log'}
          >
            <HiOutlineClipboardList className="h-5 w-5" />
          </IconButton>
          <AccountActions onLogout={onLogout} onShowProfile={onShowProfile} />
        </>
      )}
    </div>
  </div>
);

/** Props for TodosView */
export interface TodosViewProps {
  children: ReactNode;
  isAuthenticated: boolean;
  logout: () => void;
  onShowChat: () => void;
  onShowProfile: () => void;
  activitySidebar: ActivitySidebarState;
  chatSidebar: ChatSidebarState;
  onExpandChat: () => void;
  onSelectTodo: (todoId: string) => void;
}

/** Host bridge: mounts the ordito audit sidebar into a slot element. */
const AuditSidebarSlot: FC = () => {
  const slotRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (slotRef.current === null) return undefined;
    return mountAuditSidebar(slotRef.current);
  }, []);
  return <div className="contents" data-testid="audit-sidebar-slot" ref={slotRef} />;
};

/**
 * Host bridge: mounts the ordito durable assistant sidebar into a slot
 * element. The mount bridge owns the open/closed lifecycle (visibility
 * singleton, session teardown, focus restore), so the slot stays mounted
 * while authenticated and renders nothing while closed.
 */
const DurableSidebarSlot: FC = () => {
  const slotRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (slotRef.current === null) return undefined;
    return mountDurableSidebar(slotRef.current);
  }, []);
  return <div className="contents" data-testid="assistant-sidebar-slot" ref={slotRef} />;
};

/** Props for the chat sidebar slot bridge. */
interface ChatSidebarSlotProps {
  isOpen: boolean;
  selectedSessionId: string | null;
  onClose: () => void;
  onExpand: () => void;
  onSelectSession: (sessionId: string) => void;
}

/** Host bridge: mounts the ordito chat sidebar while the dock is open. */
const ChatSidebarSlot: FC<ChatSidebarSlotProps> = ({
  isOpen,
  selectedSessionId,
  onClose,
  onExpand,
  onSelectSession,
}) => {
  const slotRef = useRef<HTMLDivElement>(null);
  const handlers = useRef({ selectedSessionId, onClose, onExpand, onSelectSession });
  handlers.current = { selectedSessionId, onClose, onExpand, onSelectSession };

  useEffect(() => {
    const slot = slotRef.current;
    if (slot === null || !isOpen) return undefined;
    return mountChatSidebar(slot, {
      initialSessionId: handlers.current.selectedSessionId,
      onSelectSession: (id) => handlers.current.onSelectSession(id),
      onClose: () => handlers.current.onClose(),
      onExpand: () => handlers.current.onExpand(),
    });
  }, [isOpen]);

  return <div className="contents" data-testid="chat-sidebar-slot" ref={slotRef} />;
};

/** Main content area with header and children */
const MainContent: FC<{
  children: ReactNode;
  headerProps: HeaderProps;
}> = ({ children, headerProps }) => (
  <main className="min-w-0 flex-1 overflow-auto px-4 pt-4 pb-3" role="main">
    <Header {...headerProps} />
    {children}
    <footer className="mt-8 pb-3">
      <a href="https://eddoapp.com" rel="noreferrer" target="_BLANK">
        eddoapp.com
      </a>
    </footer>
  </main>
);

type TodoSidebarsProps = Pick<TodosViewProps, 'chatSidebar' | 'isAuthenticated' | 'onExpandChat'>;
const TodoSidebars: FC<TodoSidebarsProps> = ({ chatSidebar, isAuthenticated, onExpandChat }) => (
  <>
    {isAuthenticated && <AuditSidebarSlot />}
    {isAuthenticated && <DurableSidebarSlot />}
    {isAuthenticated && (
      <ChatSidebarSlot
        isOpen={chatSidebar.isOpen}
        onClose={chatSidebar.close}
        onExpand={onExpandChat}
        onSelectSession={chatSidebar.setSession}
        selectedSessionId={chatSidebar.selectedSessionId}
      />
    )}
  </>
);

/** Todos view wrapper */
export const TodosView: FC<TodosViewProps> = (props) => {
  const {
    children,
    isAuthenticated,
    logout,
    onShowChat,
    onShowProfile,
    activitySidebar,
    chatSidebar,
    onExpandChat,
    onSelectTodo,
  } = props;

  const headerProps: HeaderProps = {
    isAuthenticated,
    onShowChat,
    onShowProfile,
    onLogout: logout,
    showAuditSidebar: activitySidebar.isOpen,
    onToggleAuditSidebar: activitySidebar.toggle,
    showChatSidebar: chatSidebar.isOpen,
    onSelectTodo,
  };

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1">
        <MainContent headerProps={headerProps}>{children}</MainContent>
        <TodoSidebars
          chatSidebar={chatSidebar}
          isAuthenticated={isAuthenticated}
          onExpandChat={onExpandChat}
        />
      </div>
    </div>
  );
};
