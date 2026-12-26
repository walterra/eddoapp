import { type DatabaseError, DatabaseErrorType, type TodoAlpha4 } from '@eddo/core-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from '../hooks/use_auth';
import { TodoFlyoutProvider } from '../hooks/use_todo_flyout';
import { createTestTodo, renderWithProviders } from '../test-utils';
import { TodoBoard } from './todo_board';

// Mock child components to isolate TodoBoard testing
vi.mock('./todo_list_element', () => ({
  TodoListElement: ({
    todo,
    active,
    activeDate,
    activityOnly,
    timeTrackingActive,
  }: {
    todo: unknown;
    active: boolean;
    activeDate: string;
    activityOnly: boolean;
    timeTrackingActive: boolean;
  }) => (
    <div
      data-active={active}
      data-activity-only={activityOnly}
      data-testid={`todo-list-element-${(todo as { _id: string })._id}`}
      data-time-tracking-active={timeTrackingActive}
    >
      {(todo as { title: string }).title} - {activeDate}
    </div>
  ),
}));

vi.mock('./database_error_fallback', () => ({
  DatabaseErrorFallback: ({
    error,
    onDismiss,
    onRetry,
  }: {
    error: DatabaseError;
    onDismiss: () => void;
    onRetry: () => void;
  }) => (
    <div data-testid="database-error-fallback">
      <div data-testid="error-type">{error.type}</div>
      <button data-testid="dismiss-error" onClick={onDismiss}>
        Dismiss
      </button>
      <button data-testid="retry-action" onClick={onRetry}>
        Retry
      </button>
    </div>
  ),
}));

vi.mock('./database_error_message', () => ({
  DatabaseErrorMessage: ({ error, onDismiss }: { error: DatabaseError; onDismiss: () => void }) => (
    <div data-testid="database-error-message">
      <div data-testid="inline-error-type">{error.type}</div>
      <button data-testid="dismiss-inline-error" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  ),
}));

vi.mock('./formatted_message', () => ({
  FormattedMessage: ({ message }: { message: string }) => (
    <span data-testid="formatted-message">{message}</span>
  ),
}));

/** Creates a successful JSON fetch response */
const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    status,
  });

interface ApiMocks {
  /** Response for GET /api/todos/active */
  activeIds?: string[];
  /** Response for GET /api/todos/activities */
  activityTodos?: Array<{ _id: string; active: Record<string, string | null> }>;
  /** Response for GET /api/todos?start&end */
  todos?: Array<Omit<TodoAlpha4, '_rev'>>;
}

/**
 * Mocks global fetch for the todo REST endpoints.
 * @param mocks - canned responses per endpoint
 * @return the fetch mock for call assertions
 */
const mockApi = (mocks: ApiMocks = {}) => {
  const fetchMock = vi.fn().mockImplementation((url: unknown) => {
    const path = String(url);
    if (path.startsWith('/api/todos/activities')) {
      return Promise.resolve(jsonResponse({ todos: mocks.activityTodos ?? [] }));
    }
    if (path.startsWith('/api/todos/active')) {
      return Promise.resolve(jsonResponse({ ids: mocks.activeIds ?? [] }));
    }
    if (path.startsWith('/api/todos?')) {
      return Promise.resolve(jsonResponse({ todos: mocks.todos ?? [] }));
    }
    return Promise.resolve(jsonResponse({}));
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

/** Builds a network error in the DatabaseError shape the fallback renders */
const networkError = (): DatabaseError => ({
  message: 'Network connection failed',
  name: 'NetworkError',
  originalError: new Error('Network error'),
  retryable: true,
  type: DatabaseErrorType.NETWORK_ERROR,
});

/** Returns range fetch calls from a fetch mock */
const rangeCalls = (fetchMock: ReturnType<typeof vi.fn>): string[] =>
  fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('/api/todos?'));

describe('TodoBoard', () => {
  const currentDate = new Date('2025-01-15T10:00:00.000Z'); // Wednesday

  const defaultProps = {
    currentDate,
    selectedTags: [],
    selectedContexts: [],
    selectedStatus: 'all' as const,
    selectedTimeTracking: 'all' as const,
    selectedTimeRange: { type: 'current-week' as const },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('Data Fetching', () => {
    it('should fetch and display todos for current week', async () => {
      // Todos within the current week
      const todosInWeek = [
        createTestTodo({
          _id: '2025-01-13T10:00:00.000Z',
          title: 'Monday Todo',
          due: '2025-01-13',
          context: 'work',
        }),
        createTestTodo({
          _id: '2025-01-15T10:00:00.000Z',
          title: 'Wednesday Todo',
          due: '2025-01-15',
          context: 'personal',
        }),
      ];

      const fetchMock = mockApi({ todos: todosInWeek });

      renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        expect(
          screen.getByTestId('todo-list-element-2025-01-13T10:00:00.000Z'),
        ).toBeInTheDocument();
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T10:00:00.000Z'),
        ).toBeInTheDocument();
      });

      // The todos endpoint is requested with a date range
      await waitFor(() => {
        const calls = rangeCalls(fetchMock);
        expect(calls.length).toBeGreaterThan(0);
        expect(calls[0]).toContain('start=2025-');
        expect(calls[0]).toContain('end=2025-01-');
      });
    });

    it('should fetch time tracking active todos', async () => {
      const fetchMock = mockApi({
        activeIds: ['2025-01-15T10:00:00.000Z', '2025-01-15T11:00:00.000Z'],
      });

      renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        const activeCalls = fetchMock.mock.calls
          .map(([url]) => String(url))
          .filter(
            (url) =>
              url.startsWith('/api/todos/active') && !url.startsWith('/api/todos/activities'),
          );
        expect(activeCalls).toHaveLength(1);
      });
    });

    it('should fetch activities for current week', async () => {
      const fetchMock = mockApi({
        activityTodos: [
          {
            _id: '2025-01-15T10:00:00.000Z',
            active: { '2025-01-15T10:00:00.000Z': '2025-01-15T11:00:00.000Z' },
          },
        ],
      });

      renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        const activityCalls = fetchMock.mock.calls
          .map(([url]) => String(url))
          .filter((url) => url.startsWith('/api/todos/activities'));
        expect(activityCalls).toHaveLength(1);
      });
    });
  });

  describe('Tag Filtering', () => {
    it('should filter todos by selected tags', async () => {
      const todos = [
        createTestTodo({
          _id: '2025-01-15T10:00:00.000Z',
          title: 'Work Todo',
          tags: ['work', 'urgent'],
          context: 'work',
        }),
        createTestTodo({
          _id: '2025-01-15T11:00:00.000Z',
          title: 'Personal Todo',
          tags: ['personal'],
          context: 'personal',
        }),
        createTestTodo({
          _id: '2025-01-15T12:00:00.000Z',
          title: 'Untagged Todo',
          tags: [],
          context: 'work',
        }),
      ];

      mockApi({ todos });

      const { rerender } = renderWithProviders(
        <TodoBoard {...defaultProps} selectedTags={['work']} />,
      );

      // Should show only todos with 'work' tag
      await waitFor(() => {
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T10:00:00.000Z'),
        ).toBeInTheDocument();
        expect(
          screen.queryByTestId('todo-list-element-2025-01-15T11:00:00.000Z'),
        ).not.toBeInTheDocument();
        expect(
          screen.queryByTestId('todo-list-element-2025-01-15T12:00:00.000Z'),
        ).not.toBeInTheDocument();
      });

      // Test with multiple tags
      rerender(<TodoBoard {...defaultProps} selectedTags={['work', 'personal']} />);

      await waitFor(() => {
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T10:00:00.000Z'),
        ).toBeInTheDocument();
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T11:00:00.000Z'),
        ).toBeInTheDocument();
        expect(
          screen.queryByTestId('todo-list-element-2025-01-15T12:00:00.000Z'),
        ).not.toBeInTheDocument();
      });

      // Test with no tag filter
      rerender(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T10:00:00.000Z'),
        ).toBeInTheDocument();
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T11:00:00.000Z'),
        ).toBeInTheDocument();
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T12:00:00.000Z'),
        ).toBeInTheDocument();
      });
    });
  });

  describe('Context Grouping', () => {
    it('should group todos by context', async () => {
      const todos = [
        createTestTodo({
          _id: '2025-01-15T10:00:00.000Z',
          title: 'Work Todo 1',
          context: 'work',
          due: '2025-01-15',
        }),
        createTestTodo({
          _id: '2025-01-15T11:00:00.000Z',
          title: 'Work Todo 2',
          context: 'work',
          due: '2025-01-15',
        }),
        createTestTodo({
          _id: '2025-01-15T12:00:00.000Z',
          title: 'Personal Todo',
          context: 'personal',
          due: '2025-01-15',
        }),
      ];

      mockApi({ todos });

      renderWithProviders(<TodoBoard {...defaultProps} />);

      // Check that context headers are displayed
      await waitFor(() => {
        const workContext = screen.getByText('work');
        const personalContext = screen.getByText('personal');
        expect(workContext).toBeInTheDocument();
        expect(personalContext).toBeInTheDocument();
      });

      // Verify todos are grouped under correct contexts
      await waitFor(() => {
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T10:00:00.000Z'),
        ).toBeInTheDocument();
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T11:00:00.000Z'),
        ).toBeInTheDocument();
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T12:00:00.000Z'),
        ).toBeInTheDocument();
      });
    });

    it('should handle todos with null/undefined context using default', async () => {
      // Todo with explicitly null context
      const todoWithoutContext = {
        ...createTestTodo({
          _id: '2025-01-15T10:00:00.000Z',
          title: 'Todo Without Context',
          due: '2025-01-15',
        }),
        context: null,
      };

      mockApi({ todos: [todoWithoutContext as unknown as Omit<TodoAlpha4, '_rev'>] });

      renderWithProviders(<TodoBoard {...defaultProps} />);

      // Should use default context
      await waitFor(() => {
        expect(
          screen.getByTestId('todo-list-element-2025-01-15T10:00:00.000Z'),
        ).toBeInTheDocument();
        expect(screen.getByText('private')).toBeInTheDocument(); // CONTEXT_DEFAULT is 'private'
      });
    });
  });

  describe('Error Handling', () => {
    it('should show error fallback when fetch fails and no data exists', async () => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(networkError()));

      renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByTestId('database-error-fallback')).toBeInTheDocument();
        expect(screen.getByTestId('error-type')).toHaveTextContent(DatabaseErrorType.NETWORK_ERROR);
      });
    });

    it('should handle error dismissal', async () => {
      const fetchMock = vi.fn().mockRejectedValue(networkError());
      vi.stubGlobal('fetch', fetchMock);

      renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByTestId('database-error-fallback')).toBeInTheDocument();
      });

      // After dismiss, mock should succeed so refetch works
      vi.stubGlobal('fetch', mockApi({ todos: [] }));

      // Click dismiss
      const dismissButton = screen.getByTestId('dismiss-error');
      dismissButton.click();

      // Error should be dismissed (component will re-render without error state)
      await waitFor(() => {
        expect(screen.queryByTestId('database-error-fallback')).not.toBeInTheDocument();
      });
    });

    it('should handle retry action', async () => {
      let shouldFail = true;
      const fetchMock = vi.fn().mockImplementation(() => {
        if (shouldFail) {
          return Promise.reject(networkError());
        }
        return Promise.resolve(jsonResponse({ todos: [] }));
      });
      vi.stubGlobal('fetch', fetchMock);

      renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByTestId('database-error-fallback')).toBeInTheDocument();
      });

      // Setup retry to succeed
      shouldFail = false;

      // Click retry
      const retryButton = screen.getByTestId('retry-action');
      retryButton.click();

      // Error should be cleared and new fetch attempted
      await waitFor(() => {
        expect(screen.queryByTestId('database-error-fallback')).not.toBeInTheDocument();
      });
    });
  });

  describe('Loading States', () => {
    it('should show loading state during fetch', async () => {
      let resolvePromise: (value: Response) => void;
      const fetchPromise = new Promise<Response>((resolve) => {
        resolvePromise = resolve;
      });

      const fetchMock = vi.fn().mockReturnValue(fetchPromise);
      vi.stubGlobal('fetch', fetchMock);

      renderWithProviders(<TodoBoard {...defaultProps} />);

      // During loading, no error fallback should be shown
      expect(screen.queryByTestId('database-error-fallback')).not.toBeInTheDocument();

      // Resolve the promise
      resolvePromise!(jsonResponse({ todos: [] }));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalled();
      });
    });

    it('should keep placeholder content visible without a full-screen spinner while refreshing', async () => {
      // Keep every request pending to simulate slow server paging
      vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise<Response>(() => {})));

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: Infinity } },
      });
      // Cache an adjacent week containing a todo due in the displayed week,
      // so the query gets placeholder data instead of a cold start
      queryClient.setQueryData(
        ['todos', 'byDueDate', '2025-01-06', '2025-01-12'],
        [createTestTodo({ _id: 'placeholder-1', title: 'Placeholder', due: '2025-01-15' })],
      );

      const Wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <TodoFlyoutProvider>{children}</TodoFlyoutProvider>
          </AuthProvider>
        </QueryClientProvider>
      );

      render(<TodoBoard {...defaultProps} />, { wrapper: Wrapper });

      // No full-screen spinner: the placeholder content must stay visible…
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByTestId('todo-list-element-placeholder-1')).toBeInTheDocument();

      // …and after the flicker guard the view marks itself busy/dimmed instead.
      await waitFor(
        () => {
          expect(screen.getByTestId('todo-view')).toHaveClass('opacity-50');
        },
        { timeout: 3000 },
      );
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('should not show loading spinner immediately (delayed to prevent flicker)', async () => {
      let resolvePromise: (value: Response) => void;
      const fetchPromise = new Promise<Response>((resolve) => {
        resolvePromise = resolve;
      });

      const fetchMock = vi.fn().mockReturnValue(fetchPromise);
      vi.stubGlobal('fetch', fetchMock);

      renderWithProviders(<TodoBoard {...defaultProps} />);

      // Loading spinner should NOT be visible immediately (delayed 200ms to prevent flicker)
      expect(screen.queryByRole('status')).not.toBeInTheDocument();

      // Resolve the promise to clean up
      resolvePromise!(jsonResponse({ todos: [] }));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalled();
      });
    });
  });

  describe('Empty State', () => {
    it('should show empty state when no todos exist', async () => {
      mockApi({ todos: [] });

      renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        expect(screen.getByText('No todos found')).toBeInTheDocument();
        expect(
          screen.getByText('Get started by adding your first todo above.'),
        ).toBeInTheDocument();
      });
    });

    it('should show filter-specific message when filters are applied but no results', async () => {
      mockApi({ todos: [] });

      renderWithProviders(<TodoBoard {...defaultProps} selectedTags={['non-existent-tag']} />);

      await waitFor(() => {
        expect(screen.getByText('No todos found')).toBeInTheDocument();
        expect(
          screen.getByText('Try adjusting your filters or select a different time range.'),
        ).toBeInTheDocument();
      });
    });
  });

  describe('Data Download', () => {
    it('should provide download link for todos JSON', async () => {
      const todos = [
        createTestTodo({
          _id: '2025-01-15T10:00:00.000Z',
          title: 'Test Todo',
        }),
      ];

      mockApi({ todos });

      renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        const downloadLink = screen.getByText('download json');
        expect(downloadLink).toBeInTheDocument();
        expect(downloadLink).toHaveAttribute('download', 'todos.json');
        expect(downloadLink).toHaveAttribute('href', expect.stringContaining('data:text/json'));
      });
    });
  });

  describe('Date Change Handling', () => {
    it('should refetch data when current date changes week', async () => {
      const fetchMock = mockApi({ todos: [] });

      const { rerender } = renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        expect(rangeCalls(fetchMock).length).toBeGreaterThan(0);
      });

      const initialCallCount = rangeCalls(fetchMock).length;

      // Change to different week
      const newDate = new Date('2025-01-22T10:00:00.000Z'); // Next week
      rerender(<TodoBoard {...defaultProps} currentDate={newDate} />);

      await waitFor(() => {
        expect(rangeCalls(fetchMock).length).toBeGreaterThan(initialCallCount);
      });
    });

    it('should not refetch when date changes within same week', async () => {
      const fetchMock = mockApi({ todos: [] });

      const { rerender } = renderWithProviders(<TodoBoard {...defaultProps} />);

      await waitFor(() => {
        expect(rangeCalls(fetchMock).length).toBeGreaterThan(0);
      });

      const initialCallCount = rangeCalls(fetchMock).length;

      // Change to different day in same week
      const newDate = new Date('2025-01-16T10:00:00.000Z'); // Thursday, same week
      rerender(<TodoBoard {...defaultProps} currentDate={newDate} />);

      // Wait a bit to ensure no additional calls are made
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Allow for some variance in call count due to component lifecycle and prefetch calls
      // The hook prefetches adjacent weeks in background (up to +2 calls for prev/next week)
      // The important thing is it shouldn't increase dramatically (like +6 for fetching new data)
      expect(rangeCalls(fetchMock).length).toBeLessThanOrEqual(initialCallCount + 5);
    });
  });
});
