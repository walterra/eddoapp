/**
 * Database changes provider - single SSE listener for the entire app
 * Skips invalidation for local changes that were already handled by mutations
 *
 * Change events invalidate the ["todos"] resource prefix through ordito;
 * activity windows and all other todo-derived resources share the prefix.
 */

import { isTokenExpired } from '@eddo/core-client';
import { invalidateResources } from '@orditojs/core';
import {
  type FC,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { openChangesStream } from '../api/changes_stream';
import { useAuthState } from '../ordito/views/auth/use_auth_state';
import { recentMutations } from './use_recent_mutations';

/** Debounce delay for resource invalidation (ms) */
const INVALIDATION_DEBOUNCE_MS = 150;

interface DatabaseChangesContextType {
  changeCount: number;
  isListening: boolean;
}

const DatabaseChangesContext = createContext<DatabaseChangesContextType | null>(null);

interface DebounceRefs {
  timer: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  pending: React.MutableRefObject<Set<string>>;
}

interface InvalidationSchedulerConfig {
  refs: DebounceRefs;
  onFlush: (changeCount: number) => void;
}

export interface InvalidationScheduler {
  flush: () => void;
  schedule: (docId: string) => void;
}

/** Invalidates todo resources, then clears the pending set */
function invalidateTodoResources(pending: Set<string>): void {
  if (pending.size === 0) return;
  invalidateResources(['todos']);
  pending.clear();
}

/**
 * Creates the debounced invalidation scheduler.
 * Batches changed document IDs and invalidates resources after a quiet
 * period. Skips documents already handled by optimistic mutations.
 *
 * @param config debounce refs and flush callback
 * @return scheduler with schedule and flush methods
 */
export function createInvalidationScheduler(
  config: InvalidationSchedulerConfig,
): InvalidationScheduler {
  const { refs, onFlush } = config;
  const flush = (): void => {
    const changeCount = refs.pending.current.size;
    invalidateTodoResources(refs.pending.current);
    if (changeCount > 0) onFlush(changeCount);
    refs.timer.current = null;
  };
  const schedule = (docId: string): void => {
    if (recentMutations.has(docId)) {
      recentMutations.delete(docId);
      return;
    }
    refs.pending.current.add(docId);
    if (refs.timer.current) clearTimeout(refs.timer.current);
    refs.timer.current = setTimeout(flush, INVALIDATION_DEBOUNCE_MS);
  };
  return { flush, schedule };
}

/** Detects an expired auth token in localStorage */
function hasExpiredStoredToken(): boolean {
  const stored = localStorage.getItem('authToken');
  if (!stored) return false;
  try {
    return isTokenExpired((JSON.parse(stored) as { token?: string }).token ?? '');
  } catch {
    return false;
  }
}

interface ChangesStreamConfig {
  enabled: boolean;
  scheduleInvalidation: (docId: string) => void;
  setIsListening: (listening: boolean) => void;
  scheduler: InvalidationScheduler;
  onExpiredToken: () => void;
}

/** Opens the changes stream and flushes pending invalidations on teardown */
function useChangesStream(config: ChangesStreamConfig): void {
  const { enabled, scheduleInvalidation, setIsListening, scheduler, onExpiredToken } = config;
  useEffect(() => {
    if (!enabled) {
      setIsListening(false);
      return;
    }
    const stream = openChangesStream({
      onChange: (event) => scheduleInvalidation(event.id),
      onError: () => {
        // Log out when the auth token expired; otherwise EventSource reconnects
        if (hasExpiredStoredToken()) {
          onExpiredToken();
        }
      },
    });
    setIsListening(true);
    return () => {
      scheduler.flush();
      stream.close();
      setIsListening(false);
    };
  }, [enabled, scheduleInvalidation, setIsListening, scheduler, onExpiredToken]);
}

export const DatabaseChangesProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const { isAuthenticated, logout } = useAuthState();
  const [changeCount, setChangeCount] = useState(0);
  const [isListening, setIsListening] = useState(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingChangesRef = useRef<Set<string>>(new Set());

  const scheduler = useMemo(
    () =>
      createInvalidationScheduler({
        refs: { timer: debounceTimerRef, pending: pendingChangesRef },
        onFlush: (count) => setChangeCount((current) => current + count),
      }),
    [],
  );
  const scheduleInvalidation = useCallback(scheduler.schedule, [scheduler]);
  const handleExpiredToken = useCallback(() => {
    logout();
  }, [logout]);

  useChangesStream({
    enabled: isAuthenticated,
    onExpiredToken: handleExpiredToken,
    scheduleInvalidation,
    setIsListening,
    scheduler,
  });

  return (
    <DatabaseChangesContext.Provider value={{ changeCount, isListening }}>
      {children}
    </DatabaseChangesContext.Provider>
  );
};

/** Hook to subscribe to database changes */
export const useDatabaseChanges = (): DatabaseChangesContextType => {
  const context = useContext(DatabaseChangesContext);
  if (!context) {
    throw new Error('useDatabaseChanges must be used within a DatabaseChangesProvider');
  }
  return context;
};
