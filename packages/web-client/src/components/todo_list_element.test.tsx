import type { TodoAlpha4 } from '@eddo/core-client';
import '@testing-library/jest-dom';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestTodo, renderWithProviders, testTodos } from '../test-utils';
import { GlobalTodoFlyout } from './global_todo_flyout';
import { TodoListElement } from './todo_list_element';

// Mock child components to avoid complex dependencies
vi.mock('./todo_flyout', () => ({
  TodoFlyout: ({ show, onClose }: { show: boolean; onClose: () => void }) =>
    show ? (
      <div data-testid="todo-flyout">
        <button onClick={onClose}>Close Modal</button>
      </div>
    ) : null,
}));

// Mock useAuditLog to avoid AuthProvider dependency
vi.mock('../hooks/use_audit_log', () => ({
  useAuditLog: () => ({
    logAudit: vi.fn(),
  }),
}));

vi.mock('./tag_display', () => ({
  TagDisplay: ({ tags }: { tags: string[] }) => (
    <div data-testid="tag-display">
      {tags.map((tag) => (
        <span data-testid={`tag-${tag}`} key={tag}>
          {tag}
        </span>
      ))}
    </div>
  ),
}));

vi.mock('./formatted_message', () => ({
  FormattedMessage: ({ message }: { message: string }) => <span>{message}</span>,
}));

// Mock the useActiveTimer hook to control timer behavior
vi.mock('../hooks/use_active_timer', () => ({
  useActiveTimer: vi.fn(() => ({ counter: 0 })),
}));

/** Creates a successful JSON fetch response */
const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    status,
  });

/** Collects PUT request bodies sent to the todo API from a fetch mock */
const putBodies = (fetchMock: ReturnType<typeof vi.fn>): string[] =>
  fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    .map(([, init]) => String((init as RequestInit).body));

describe('TodoListElement', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const defaultProps = {
    active: false,
    activeDate: '2025-07-12',
    activityOnly: false,
    timeTrackingActive: false,
  };

  describe('Basic Rendering', () => {
    it('renders todo title', () => {
      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.active as TodoAlpha4} />,
      );

      expect(screen.getByText('Active Todo')).toBeInTheDocument();
    });

    it('renders link icon when todo has link', () => {
      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.withLink as TodoAlpha4} />,
      );

      const link = screen.getByRole('link', { name: 'Open link' });
      expect(link).toHaveAttribute('href', 'https://example.com');
      expect(link).toHaveAttribute('target', '_blank');
    });

    it('renders tags when todo has tags', () => {
      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.withTags as TodoAlpha4} />,
      );

      expect(screen.getByTestId('tag-urgent')).toBeInTheDocument();
      expect(screen.getByTestId('tag-work')).toBeInTheDocument();
    });

    it('applies active styling when active prop is true', () => {
      const { container } = renderWithProviders(
        <TodoListElement {...defaultProps} active={true} todo={testTodos.active as TodoAlpha4} />,
      );

      // Check for the main container with active ring styling (changed from border to ring)
      const todoElement = container.querySelector('[class*="ring-sky-600"]');
      expect(todoElement).toBeInTheDocument();
    });

    it('shows completed styling for completed todos', () => {
      const { container } = renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.completed as TodoAlpha4} />,
      );

      // Find the span with completed styling
      const styledSpan = container.querySelector('.line-through');
      expect(styledSpan).toBeInTheDocument();
      expect(styledSpan).toHaveClass('text-neutral-400');
    });
  });

  describe('Checkbox Functionality', () => {
    it('renders checkbox checked for completed todos', () => {
      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.completed as TodoAlpha4} />,
      );

      const checkbox = screen.getByRole('checkbox');
      expect(checkbox).toBeChecked();
    });

    it('renders checkbox unchecked for incomplete todos', () => {
      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.active as TodoAlpha4} />,
      );

      const checkbox = screen.getByRole('checkbox');
      expect(checkbox).not.toBeChecked();
    });

    it('does not render checkbox in activity-only mode', () => {
      renderWithProviders(
        <TodoListElement
          {...defaultProps}
          activityOnly={true}
          todo={testTodos.active as TodoAlpha4}
        />,
      );

      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('toggles todo completion when checkbox is clicked', async () => {
      const user = userEvent.setup();
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ ...testTodos.active, completed: '2025-07-12T10:00:00.000Z' }),
        );
      vi.stubGlobal('fetch', fetchMock);

      const todo = { ...testTodos.active, _rev: '1-test' } as TodoAlpha4;

      renderWithProviders(<TodoListElement {...defaultProps} todo={todo} />);

      const checkbox = screen.getByRole('checkbox');
      await user.click(checkbox);

      await waitFor(() => {
        const bodies = putBodies(fetchMock);
        expect(bodies).toHaveLength(1);
        expect(JSON.parse(bodies[0]!).completed).toBeTruthy();
      });
    });

    it('creates repeat todo when completing a repeating todo', async () => {
      const user = userEvent.setup();
      const fetchMock = vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ ...testTodos.repeating, completed: '2025-07-12T10:00:00.000Z' }),
        );
      vi.stubGlobal('fetch', fetchMock);

      const todo = { ...testTodos.repeating, _rev: '1-test' } as TodoAlpha4;

      renderWithProviders(<TodoListElement {...defaultProps} todo={todo} />);

      const checkbox = screen.getByRole('checkbox');
      await user.click(checkbox);

      await waitFor(() => {
        // Completion update plus a created repeat successor
        expect(putBodies(fetchMock)).toHaveLength(1);
        const posts = fetchMock.mock.calls.filter(
          ([, init]) => (init as RequestInit | undefined)?.method === 'POST',
        );
        expect(posts).toHaveLength(1);
        expect(JSON.parse(String((posts[0]![1] as RequestInit).body))).toMatchObject({
          repeat: 1,
          title: 'Daily Todo',
        });
      });
    });

    it('disables checkbox during update', async () => {
      const user = userEvent.setup();

      // Create a pending fetch promise to control timing
      let resolveFetch: (value: Response) => void;
      const pendingFetch = new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
      vi.stubGlobal('fetch', vi.fn().mockReturnValue(pendingFetch));

      const todo = { ...testTodos.active, _rev: '1-test' } as TodoAlpha4;

      renderWithProviders(<TodoListElement {...defaultProps} todo={todo} />);

      const checkbox = screen.getByRole('checkbox');

      // Start the click - this will be pending
      user.click(checkbox);

      // Wait a bit and then check if disabled
      await waitFor(() => {
        expect(checkbox).toBeDisabled();
      });

      // Resolve the operation
      resolveFetch!(jsonResponse(testTodos.active));
    });

    it('handles checkbox toggle errors gracefully', async () => {
      const user = userEvent.setup();

      // Simulate a failing API request
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Database error')));

      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.active as TodoAlpha4} />,
      );

      const checkbox = screen.getByRole('checkbox');
      await user.click(checkbox);

      // Test focuses on user-visible error handling, not console output
      await waitFor(() => {
        expect(screen.getByText('Failed to update todo')).toBeInTheDocument();
      });
    });

    it('allows dismissing error messages', async () => {
      const user = userEvent.setup();

      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Database error')));

      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.active as TodoAlpha4} />,
      );

      const checkbox = screen.getByRole('checkbox');
      await user.click(checkbox);

      await waitFor(() => {
        expect(screen.getByText('Failed to update todo')).toBeInTheDocument();
      });

      const dismissButton = screen.getByRole('button', { name: '×' });
      await user.click(dismissButton);

      expect(screen.queryByText('Failed to update todo')).not.toBeInTheDocument();
    });
  });

  describe('Time Tracking', () => {
    it('shows play button for todos without active time tracking', () => {
      const todoWithoutTracking = {
        ...createTestTodo({
          _id: '2025-07-12T13:00:00.000Z',
          title: 'Todo without tracking',
          active: {},
        }),
        _rev: '1-test',
      } as TodoAlpha4;

      renderWithProviders(<TodoListElement {...defaultProps} todo={todoWithoutTracking} />);

      expect(screen.getByTestId('play-button')).toBeInTheDocument();
    });

    it('shows pause button for todos with active time tracking', () => {
      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.active as TodoAlpha4} />,
      );

      expect(screen.getByTestId('pause-button')).toBeInTheDocument();
    });

    it('does not show time tracking buttons in activity-only mode', () => {
      renderWithProviders(
        <TodoListElement
          {...defaultProps}
          activityOnly={true}
          todo={testTodos.active as TodoAlpha4}
        />,
      );

      // Should not have any buttons in activity-only mode
      expect(screen.queryByTestId('play-button')).not.toBeInTheDocument();
      expect(screen.queryByTestId('pause-button')).not.toBeInTheDocument();
    });

    it('hides time tracking button when another todo is actively tracking', () => {
      const todoWithoutTracking = {
        ...createTestTodo({
          _id: '2025-07-12T13:00:00.000Z',
          title: 'Todo without tracking',
          active: {},
        }),
        _rev: '1-test',
      } as TodoAlpha4;

      renderWithProviders(
        <TodoListElement {...defaultProps} timeTrackingActive={true} todo={todoWithoutTracking} />,
      );

      // Should not have play button when another todo is tracking
      expect(screen.queryByTestId('play-button')).not.toBeInTheDocument();
    });

    it('shows time tracking button even when other todo is tracking if this todo is actively tracking', () => {
      renderWithProviders(
        <TodoListElement
          {...defaultProps}
          timeTrackingActive={true}
          todo={testTodos.active as TodoAlpha4}
        />,
      );

      // Should have pause button even when other todo is tracking
      expect(screen.getByTestId('pause-button')).toBeInTheDocument();
    });

    it('starts time tracking when play button is clicked', async () => {
      const user = userEvent.setup();
      const todoWithoutTracking = {
        ...createTestTodo({
          _id: '2025-07-12T13:00:00.000Z',
          title: 'Todo without tracking',
          active: {},
        }),
        _rev: '1-test',
      } as TodoAlpha4;
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(todoWithoutTracking));
      vi.stubGlobal('fetch', fetchMock);

      renderWithProviders(<TodoListElement {...defaultProps} todo={todoWithoutTracking} />);

      // Find and click the play button
      const playButton = screen.getByTestId('play-button');
      await user.click(playButton);

      await waitFor(() => {
        const bodies = putBodies(fetchMock);
        expect(bodies).toHaveLength(1);
        const activeEntries = Object.values(JSON.parse(bodies[0]!).active);
        expect(activeEntries).toContain(null); // Should have an open time entry
      });
    });

    it('stops time tracking when pause button is clicked', async () => {
      const user = userEvent.setup();
      const todo = { ...testTodos.active, _rev: '1-test' } as TodoAlpha4;
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(testTodos.active));
      vi.stubGlobal('fetch', fetchMock);

      renderWithProviders(<TodoListElement {...defaultProps} todo={todo} />);

      // Find and click the pause button
      const pauseButton = screen.getByTestId('pause-button');
      await user.click(pauseButton);

      await waitFor(() => {
        const bodies = putBodies(fetchMock);
        expect(bodies).toHaveLength(1);
        const activeEntries = Object.values(JSON.parse(bodies[0]!).active);
        expect(activeEntries).not.toContain(null); // Should have no open time entries
      });
    });

    it('displays active duration for todos with time tracking', () => {
      const todoWithDuration = {
        ...createTestTodo({
          _id: '2025-07-12T13:00:00.000Z',
          title: 'Todo with duration',
          active: {
            '2025-07-12T13:00:00.000Z': '2025-07-12T14:00:00.000Z', // 1 hour
          },
        }),
        _rev: '1-test',
      } as TodoAlpha4;

      renderWithProviders(
        <TodoListElement {...defaultProps} activeDate="2025-07-12" todo={todoWithDuration} />,
      );

      expect(screen.getByText('1h')).toBeInTheDocument();
    });

    it('handles time tracking errors gracefully', async () => {
      const user = userEvent.setup();

      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Database error')));

      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.active as TodoAlpha4} />,
      );

      // Find and click the pause button
      const pauseButton = screen.getByTestId('pause-button');
      await user.click(pauseButton);

      await waitFor(() => {
        expect(screen.getByText('Failed to update todo')).toBeInTheDocument();
      });
    });
  });

  describe('View Flyout', () => {
    it('opens exactly one flyout when title is clicked', async () => {
      const user = userEvent.setup();

      // Mirrors the app: the card has no own flyout, GlobalTodoFlyout owns it.
      // Regression test for #728: kanban cards used to render a second flyout.
      renderWithProviders(
        <>
          <TodoListElement {...defaultProps} todo={testTodos.active as TodoAlpha4} />
          <GlobalTodoFlyout />
        </>,
      );

      expect(screen.queryByTestId('todo-flyout')).not.toBeInTheDocument();

      const titleButton = screen.getByRole('button', { name: 'Active Todo' });
      await user.click(titleButton);

      await waitFor(() => {
        expect(screen.getAllByTestId('todo-flyout')).toHaveLength(1);
      });
    });

    it('keeps action buttons hidden in activity-only mode', () => {
      renderWithProviders(
        <TodoListElement
          {...defaultProps}
          activityOnly={true}
          todo={testTodos.active as TodoAlpha4}
        />,
      );

      expect(screen.queryByTestId('pause-button')).not.toBeInTheDocument();
      expect(screen.queryByTestId('play-button')).not.toBeInTheDocument();
    });
  });

  describe('Disabled States', () => {
    it('disables all buttons during update operations', async () => {
      const user = userEvent.setup();

      // Mock fetch to create a pending promise that we can control
      let resolveFetch: (value: Response) => void;
      const pendingFetch = new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
      vi.stubGlobal('fetch', vi.fn().mockReturnValue(pendingFetch));

      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.active as TodoAlpha4} />,
      );

      const checkbox = screen.getByRole('checkbox');
      const pauseButton = screen.getByTestId('pause-button');

      // Start an update operation
      user.click(checkbox);

      await waitFor(() => {
        expect(checkbox).toBeDisabled();
        expect(pauseButton).toBeDisabled();
      });

      // Resolve the promise to complete the update
      resolveFetch!(jsonResponse(testTodos.active));
    });

    it('prevents multiple simultaneous time tracking operations', async () => {
      const user = userEvent.setup();

      // Mock fetch to be slower so we can test simultaneous clicks
      let resolveFirst: (value: Response) => void;
      const firstPromise = new Promise<Response>((resolve) => {
        resolveFirst = resolve;
      });

      const mockFetch = vi.fn().mockReturnValue(firstPromise);
      vi.stubGlobal('fetch', mockFetch);

      renderWithProviders(
        <TodoListElement {...defaultProps} todo={testTodos.active as TodoAlpha4} />,
      );

      // Find the pause button
      const pauseButton = screen.getByTestId('pause-button');

      // Click once to start the operation
      await user.click(pauseButton);

      // Wait a tick for the mutation to start
      await waitFor(() => {
        expect(putBodies(mockFetch)).toHaveLength(1);
      });

      // Try to click again while first operation is still pending
      // These should be ignored because mutation is pending
      await user.click(pauseButton);
      await user.click(pauseButton);

      // Resolve the first operation
      resolveFirst!(jsonResponse(testTodos.active));

      // Wait for mutation to complete
      await waitFor(() => {
        expect(pauseButton).not.toBeDisabled();
      });

      // Should still only have been called once
      expect(putBodies(mockFetch)).toHaveLength(1);
    });
  });
});
