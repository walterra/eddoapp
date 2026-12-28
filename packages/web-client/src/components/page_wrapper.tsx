/**
 * Page wrapper component - manages app views and sidebar state.
 */
import { lazy, Suspense, useCallback, useEffect, useState, type FC } from 'react';

import { useAssistantSidebar } from '../hooks/use_assistant_sidebar';
import { useProfile } from '../hooks/use_profile';
import { useTodoFlyoutContext } from '../hooks/use_todo_flyout';
import { auditSidebar } from '../ordito/views/audit/audit_sidebar_state';
import { useOrditoSignal } from '../ordito_react';
import { TodosView } from './todos_view';
import { UserProfile } from './user_profile';

// Lazy load chat - it's heavy due to @assistant-ui dependencies
// Pending swap: the ordito assistant workspace view (src/ordito/views/assistant)
// covers the chat session list + panel, but the sidebar surface here stays React:
// page_wrapper owns the docked/expanded sidebar state (open/selectedSessionId)
// and the chat UI depends on surfaces the ordito port intentionally skips
// (NewSessionDialog options, reasoning-preference toggle, live tool progress;
// see ordito/views/assistant/PARITY.md). Swapping needs a host-contract change,
// not a drop-in mount.
const ChatView = lazy(() => import('./chat_view').then((m) => ({ default: m.ChatView })));

/** Loading fallback for lazy views */
const ViewLoadingFallback = () => (
  <div className="flex h-screen items-center justify-center bg-neutral-50 dark:bg-neutral-900">
    <div className="text-center">
      <div className="mb-2 h-8 w-8 animate-spin rounded-full border-4 border-gray-300 border-t-blue-600 dark:border-gray-600 dark:border-t-blue-400" />
      <p className="text-sm text-gray-500 dark:text-gray-400">Loading...</p>
    </div>
  </div>
);

/** Activity sidebar state: ordito singleton mirrored into React, persisted to preferences. */
function useActivitySidebar() {
  const { profile, updatePreferences } = useProfile();
  const isOpen = useOrditoSignal(auditSidebar.expanded);

  useEffect(() => {
    if (profile?.preferences?.activitySidebarOpen !== undefined) {
      auditSidebar.initExpanded(profile.preferences.activitySidebarOpen);
    }
  }, [profile?.preferences?.activitySidebarOpen]);

  // Sidebar-driven toggles (collapse button) persist through this handler.
  useEffect(() => {
    auditSidebar.onExpandedChange((open: boolean) => {
      void updatePreferences({ activitySidebarOpen: open });
    });
    return () => auditSidebar.onExpandedChange(undefined);
  }, [updatePreferences]);

  const toggle = useCallback(() => {
    auditSidebar.toggle();
  }, []);

  const setOpen = useCallback((open: boolean) => {
    auditSidebar.setExpanded(open);
  }, []);

  return { isOpen, toggle, setOpen };
}

/** Hook for chat sidebar state with optimistic updates and persistence */
function useChatSidebar() {
  const { profile, updatePreferences } = useProfile();
  const [isOpen, setIsOpen] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.preferences?.chatSidebarOpen !== undefined) {
      setIsOpen(profile.preferences.chatSidebarOpen);
    }
    if (profile?.preferences?.chatSidebarSessionId !== undefined) {
      setSelectedSessionId(profile.preferences.chatSidebarSessionId ?? null);
    }
  }, [profile?.preferences?.chatSidebarOpen, profile?.preferences?.chatSidebarSessionId]);

  const setOpen = useCallback(
    (open: boolean) => {
      setIsOpen(open);
      void updatePreferences({ chatSidebarOpen: open });
    },
    [updatePreferences],
  );

  const setSession = useCallback(
    (sessionId: string | null) => {
      setSelectedSessionId(sessionId);
      void updatePreferences({ chatSidebarSessionId: sessionId ?? undefined });
    },
    [updatePreferences],
  );

  const open = useCallback(
    (sessionId?: string) => {
      setIsOpen(true);
      if (sessionId) setSelectedSessionId(sessionId);
      void updatePreferences({
        chatSidebarOpen: true,
        ...(sessionId ? { chatSidebarSessionId: sessionId } : {}),
      });
    },
    [updatePreferences],
  );

  const close = useCallback(() => {
    setIsOpen(false);
    void updatePreferences({ chatSidebarOpen: false });
  }, [updatePreferences]);

  return { isOpen, selectedSessionId, setOpen, setSession, open, close };
}

/** Props for PageWrapper */
interface PageWrapperProps {
  children?: React.ReactNode;
  logout: () => void;
  isAuthenticated: boolean;
}

/** App view type */
export type AppView = 'todos' | 'profile' | 'chat';

/** Hook for chat navigation handlers */
function useChatNavigation(
  chatSidebar: ReturnType<typeof useChatSidebar>,
  setCurrentView: (view: AppView) => void,
) {
  const handleDockChat = useCallback(() => {
    chatSidebar.open();
    setCurrentView('todos');
  }, [chatSidebar, setCurrentView]);

  const handleExpandChat = useCallback(() => {
    chatSidebar.close();
    setCurrentView('chat');
  }, [chatSidebar, setCurrentView]);

  const handleChatClick = useCallback(() => {
    if (chatSidebar.isOpen) {
      chatSidebar.close();
    } else {
      chatSidebar.open();
    }
  }, [chatSidebar]);

  return { handleDockChat, handleExpandChat, handleChatClick };
}

/** Main page wrapper component */
export const PageWrapper: FC<PageWrapperProps> = ({ children, logout, isAuthenticated }) => {
  const [currentView, setCurrentView] = useState<AppView>('todos');
  const activitySidebar = useActivitySidebar();
  const chatSidebar = useChatSidebar();
  const assistantSidebar = useAssistantSidebar();
  const { openTodoById } = useTodoFlyoutContext();
  const chatNav = useChatNavigation(chatSidebar, setCurrentView);

  const handleSelectTodo = useCallback(
    (todoId: string) => {
      void openTodoById(todoId);
    },
    [openTodoById],
  );

  if (currentView === 'profile') {
    return <UserProfile onClose={() => setCurrentView('todos')} />;
  }

  if (currentView === 'chat') {
    return (
      <Suspense fallback={<ViewLoadingFallback />}>
        <ChatView
          onBack={() => setCurrentView('todos')}
          onDock={chatNav.handleDockChat}
          onLogout={logout}
          onProfile={() => setCurrentView('profile')}
        />
      </Suspense>
    );
  }

  return (
    <TodosView
      activitySidebar={activitySidebar}
      assistantSidebar={assistantSidebar}
      chatSidebar={chatSidebar}
      isAuthenticated={isAuthenticated}
      logout={logout}
      onExpandChat={chatNav.handleExpandChat}
      onSelectTodo={handleSelectTodo}
      onShowChat={chatNav.handleChatClick}
      onShowProfile={() => setCurrentView('profile')}
    >
      {children}
    </TodosView>
  );
};
