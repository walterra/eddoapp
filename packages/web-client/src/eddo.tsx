import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';

import { GlobalTodoFlyout } from './components/global_todo_flyout';
import { Login } from './components/login';
import { PageWrapper } from './components/page_wrapper';
import { Register } from './components/register';
import type { CompletionStatus } from './components/status_filter';
import type { TimeRange } from './components/time_range_filter';
import type { TimeTrackingStatus } from './components/time_tracking_filter';
import { TodoFilters } from './components/todo_filters';
import { createQueryClient } from './config/query_client';
import { AuthProvider, useAuth } from './hooks/use_auth';
import { DatabaseChangesProvider } from './hooks/use_database_changes';
import { useFilterPreferences } from './hooks/use_filter_preferences';
import { HighlightProvider } from './hooks/use_highlight_context';
import { usePreferencesStream } from './hooks/use_preferences_stream';
import { initializeTheme } from './hooks/use_theme';
import { TodoFlyoutProvider } from './hooks/use_todo_flyout';
import { UserTimeZoneProvider } from './hooks/use_user_timezone';
import { useViewPreferences } from './hooks/use_view_preferences';
import { mountOrditoIslands } from './ordito/shell/ordito_islands';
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

/** Hook for filter preference handlers */
function useFilterHandlers() {
  const prefs = useFilterPreferences();
  const [selectedTimeTracking, setSelectedTimeTracking] = useState<TimeTrackingStatus>(
    prefs.selectedTimeTracking,
  );

  useEffect(() => {
    setSelectedTimeTracking(prefs.selectedTimeTracking);
  }, [prefs.selectedTimeTracking]);

  return {
    prefs,
    selectedTimeTracking,
    handleCurrentDateChange: (date: Date) => {
      prefs.setCurrentDate(date);
    },
    handleSelectedTagsChange: (tags: string[]) => {
      prefs.setSelectedTags(tags);
    },
    handleSelectedContextsChange: (contexts: string[]) => {
      prefs.setSelectedContexts(contexts);
    },
    handleSelectedStatusChange: (status: CompletionStatus) => {
      prefs.setSelectedStatus(status);
    },
    handleSelectedTimeTrackingChange: (status: TimeTrackingStatus) => {
      setSelectedTimeTracking(status);
      prefs.setSelectedTimeTracking(status);
    },
    handleSelectedTimeRangeChange: (timeRange: TimeRange) => {
      prefs.setSelectedTimeRange(timeRange);
    },
  };
}

/** Todo filters with view mode handling */
function TodoFiltersSection({
  handlers,
  viewPrefs,
}: {
  handlers: ReturnType<typeof useFilterHandlers>;
  viewPrefs: ReturnType<typeof useViewPreferences>;
}) {
  const { prefs, selectedTimeTracking, ...rest } = handlers;
  const { viewMode, tableColumns, isLoading, setViewMode, setTableColumns } = viewPrefs;
  return (
    <TodoFilters
      batchUpdateFilters={prefs.batchUpdate}
      currentDate={prefs.currentDate}
      isViewPrefsLoading={isLoading}
      onTableColumnsChange={async (cols) => {
        await setTableColumns(cols);
      }}
      onViewModeChange={async (mode) => {
        await setViewMode(mode);
      }}
      selectedContexts={prefs.selectedContexts}
      selectedStatus={prefs.selectedStatus}
      selectedTags={prefs.selectedTags}
      selectedTimeRange={prefs.selectedTimeRange}
      selectedTimeTracking={selectedTimeTracking}
      setCurrentDate={rest.handleCurrentDateChange}
      setSelectedContexts={rest.handleSelectedContextsChange}
      setSelectedStatus={rest.handleSelectedStatusChange}
      setSelectedTags={rest.handleSelectedTagsChange}
      setSelectedTimeRange={rest.handleSelectedTimeRangeChange}
      setSelectedTimeTracking={rest.handleSelectedTimeTrackingChange}
      tableColumns={tableColumns}
      viewMode={viewMode}
    />
  );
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
function TodoContentView({
  prefs,
  selectedTimeTracking,
  timeZone,
  viewMode,
}: {
  prefs: ReturnType<typeof useFilterPreferences>;
  selectedTimeTracking: TimeTrackingStatus;
  timeZone: string;
  viewMode: string;
}) {
  const common = {
    currentDate: prefs.currentDate,
    selectedContexts: prefs.selectedContexts,
    selectedStatus: prefs.selectedStatus,
    selectedTags: prefs.selectedTags,
    selectedTimeRange: prefs.selectedTimeRange,
    selectedTimeTracking,
  };

  // Host settings the ordito islands mount with; the marker re-keys whenever
  // one of them changes, which remounts the island on the new snapshot.
  const islandSettings: OrditoIslandSettings = {
    now: prefs.currentDate,
    selectedTimeRange: prefs.selectedTimeRange,
    timeZone,
  };
  const islandKey = `${timeZone}|${prefs.currentDate.toISOString()}|${prefs.selectedTimeRange.type}|${prefs.selectedTimeRange.startDate ?? ''}|${prefs.selectedTimeRange.endDate ?? ''}`;

  const renderView = () => {
    switch (viewMode) {
      case 'kanban':
        return <OrditoIslandMarker key={islandKey} name="todo-board" settings={islandSettings} />;
      case 'table':
        return <OrditoIslandMarker key={islandKey} name="todo-table" settings={islandSettings} />;
      case 'graph':
        return <TodoGraph {...common} />;
      default:
        return <OrditoIslandMarker key={islandKey} name="todo-board" settings={islandSettings} />;
    }
  };

  return <Suspense fallback={<ViewLoadingFallback />}>{renderView()}</Suspense>;
}

/** Authenticated todo app content */
function TodoApp({ logout }: { logout: () => void }) {
  const viewPrefs = useViewPreferences();
  const handlers = useFilterHandlers();
  const timeZone = handlers.prefs.timeZone;
  return (
    <UserTimeZoneProvider timeZone={timeZone}>
      <PageWrapper isAuthenticated={true} logout={logout}>
        <TodoFiltersSection handlers={handlers} viewPrefs={viewPrefs} />
        <TodoContentView
          key={timeZone}
          prefs={handlers.prefs}
          selectedTimeTracking={handlers.selectedTimeTracking}
          timeZone={timeZone}
          viewMode={viewPrefs.viewMode}
        />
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
