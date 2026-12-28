import { effect, effectScope } from '@orditojs/core';
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';

import { type ViewMode } from '@eddo/core-shared';

import { GlobalTodoFlyout } from './components/global_todo_flyout';
import { Login } from './components/login';
import { PageWrapper } from './components/page_wrapper';
import { Register } from './components/register';
import type { CompletionStatus } from './components/status_filter';
import type { TimeRange } from './components/time_range_filter';
import type { TimeTrackingStatus } from './components/time_tracking_filter';
import { createQueryClient } from './config/query_client';
import { AuthProvider, useAuth } from './hooks/use_auth';
import { DatabaseChangesProvider } from './hooks/use_database_changes';
import { HighlightProvider } from './hooks/use_highlight_context';
import { usePreferencesStream } from './hooks/use_preferences_stream';
import { initializeTheme } from './hooks/use_theme';
import { TodoFlyoutProvider } from './hooks/use_todo_flyout';
import { UserTimeZoneProvider } from './hooks/use_user_timezone';
import { mountOrditoIslands } from './ordito/shell/ordito_islands';
import { filterBar } from './ordito/views/filter_bar/filter_bar_state';
import { mountFilterBar } from './ordito/views/filter_bar/filter_bar_view';
import { type OrditoIslandSettings, setOrditoIslandSettings } from './ordito/views/island_settings';
// Registers the migrated ordito islands (todo-board, todo-table); the view
// chunks themselves load lazily on first marker mount.
import './ordito/views/islands';

// Lazy load view components - loaded only when user navigates to that view
const TodoGraph = lazy(() =>
  import('./components/todo_graph').then((m) => ({ default: m.TodoGraph })),
);

function PreferencesStreamProvider() {
  usePreferencesStream();
  return null;
}

interface AuthenticatedAppProps {
  authenticate: (username: string, password: string) => Promise<boolean>;
  register: (
    username: string,
    email: string,
    password: string,
    telegramId?: number,
  ) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  isAuthenticated: boolean;
  isAuthenticating: boolean;
}

/** React mirror of the ordito filter-bar signals the content views consume. */
interface FilterBarSnapshot {
  currentDate: Date;
  selectedContexts: string[];
  selectedStatus: CompletionStatus;
  selectedTags: string[];
  selectedTimeRange: TimeRange;
  selectedTimeTracking: TimeTrackingStatus;
  timeZone: string;
  viewMode: ViewMode;
}

/** Reads every content-relevant filter-bar signal once. */
function readFilterBarSnapshot(): FilterBarSnapshot {
  return {
    currentDate: filterBar.currentDate(),
    selectedContexts: filterBar.selectedContexts(),
    selectedStatus: filterBar.status(),
    selectedTags: filterBar.selectedTags(),
    selectedTimeRange: filterBar.timeRange(),
    selectedTimeTracking: filterBar.timeTracking(),
    timeZone: filterBar.timeZone(),
    viewMode: filterBar.viewMode(),
  };
}

/**
 * Mirrors the ordito filter-bar signals into React state.
 *
 * The filter bar (ordito) owns and persists all filter state; React views
 * that still consume plain props (TodoGraph, UserTimeZoneProvider) read the
 * mirrored snapshot. The ordito effect re-runs whenever any signal changes —
 * including the async hydration from stored preferences — and the scope
 * disposes the effect on unmount.
 */
function useFilterBarSnapshot(): FilterBarSnapshot {
  const [snapshot, setSnapshot] = useState<FilterBarSnapshot>(readFilterBarSnapshot);
  useEffect(() => {
    const scope = effectScope();
    scope.run(() => {
      effect(() => {
        setSnapshot(readFilterBarSnapshot());
      });
    });
    return () => scope.dispose();
  }, []);
  return snapshot;
}

/** Ordito filter bar mounted into its placeholder (owns state + hydration). */
function OrditoFilterBar() {
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = containerRef.current;
    return el === null ? undefined : mountFilterBar(el);
  }, []);
  return <div ref={containerRef} />;
}

/** Loading fallback for lazy-loaded views */
function ViewLoadingFallback() {
  return (
    <div className="flex h-96 items-center justify-center">
      <div className="text-center">
        <div className="mb-2 h-8 w-8 animate-spin rounded-full border-4 border-gray-300 border-t-blue-600 dark:border-gray-600 dark:border-t-blue-400" />
        <p className="text-sm text-gray-500 dark:text-gray-400">Loading view...</p>
      </div>
    </div>
  );
}

/**
 * Ordito island marker: an ordito view mounts into this element through the
 * shell's island registry.
 *
 * The shell doc (ordito/shell/SHELL_INTEGRATION.md) suggests one
 * `mountOrditoIslands(document.body)` effect in AuthenticatedApp; this host
 * mounts per marker instead because the markers are dynamic (view-mode
 * switching re-keys them). A one-shot body scan would never see a marker
 * mounted later and would orphan the previous island when React swaps a
 * keyed marker out. The marker publishes the settings snapshot before
 * scanning, so the island loader always reads the current host settings.
 */
function OrditoIslandMarker({ name, settings }: { name: string; settings: OrditoIslandSettings }) {
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setOrditoIslandSettings(settings);
    const el = containerRef.current;
    return el === null ? undefined : mountOrditoIslands(el);
    // Settings are a mount-time snapshot: the host re-keys the marker when a
    // setting changes, so this effect must not depend on settings.
  }, []);
  return <div data-ordito-island={name} ref={containerRef} />;
}

/** Todo content view (board or table islands, graph still React) */
function TodoContentView({ filters }: { filters: FilterBarSnapshot }) {
  const { currentDate, selectedTimeRange, timeZone, viewMode } = filters;

  // Host settings the ordito islands mount with; the marker re-keys whenever
  // one of them changes, which remounts the island on the new snapshot.
  const islandSettings: OrditoIslandSettings = {
    now: currentDate,
    selectedTimeRange,
    timeZone,
  };
  const islandKey = `${timeZone}|${currentDate.toISOString()}|${selectedTimeRange.type}|${selectedTimeRange.startDate ?? ''}|${selectedTimeRange.endDate ?? ''}`;

  const renderView = () => {
    switch (viewMode) {
      case 'kanban':
        return <OrditoIslandMarker key={islandKey} name="todo-board" settings={islandSettings} />;
      case 'table':
        return <OrditoIslandMarker key={islandKey} name="todo-table" settings={islandSettings} />;
      case 'graph':
        return <TodoGraph {...filters} />;
      default:
        return <OrditoIslandMarker key={islandKey} name="todo-board" settings={islandSettings} />;
    }
  };

  return <Suspense fallback={<ViewLoadingFallback />}>{renderView()}</Suspense>;
}

/** Authenticated todo app content */
function TodoApp({ logout }: { logout: () => void }) {
  const filters = useFilterBarSnapshot();
  const timeZone = filters.timeZone;
  return (
    <UserTimeZoneProvider timeZone={timeZone}>
      <PageWrapper isAuthenticated={true} logout={logout}>
        <OrditoFilterBar />
        <TodoContentView filters={filters} />
      </PageWrapper>
      <GlobalTodoFlyout key={timeZone} />
    </UserTimeZoneProvider>
  );
}

function AuthenticatedApp({
  authenticate,
  register,
  logout,
  isAuthenticated,
  isAuthenticating,
}: AuthenticatedAppProps) {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  useEffect(() => {
    if (!isAuthenticated) setAuthMode('login');
  }, [isAuthenticated]);

  if (!isAuthenticated) {
    return authMode === 'register' ? (
      <Register
        isAuthenticating={isAuthenticating}
        onBackToLogin={() => setAuthMode('login')}
        onRegister={register}
      />
    ) : (
      <Login
        isAuthenticating={isAuthenticating}
        onGoToRegister={() => setAuthMode('register')}
        onLogin={authenticate}
      />
    );
  }

  return (
    <DatabaseChangesProvider>
      <HighlightProvider>
        <TodoFlyoutProvider>
          <PreferencesStreamProvider />
          <TodoApp logout={logout} />
        </TodoFlyoutProvider>
      </HighlightProvider>
    </DatabaseChangesProvider>
  );
}

function EddoContent() {
  const { username, isAuthenticated, authenticate, register, logout, isAuthenticating } = useAuth();

  // Recreate queryClient when username changes to clear cache between users
  const queryClient = useMemo(() => createQueryClient(), [username]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthenticatedApp
        authenticate={authenticate}
        isAuthenticated={isAuthenticated}
        isAuthenticating={isAuthenticating}
        logout={logout}
        register={register}
      />
      <ReactQueryDevtools buttonPosition="bottom-left" initialIsOpen={false} />
    </QueryClientProvider>
  );
}

// Initialize theme before React renders to prevent flash of wrong theme
initializeTheme();

export function Eddo() {
  return (
    <AuthProvider>
      <EddoContent />
    </AuthProvider>
  );
}
