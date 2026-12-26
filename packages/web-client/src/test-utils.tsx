// Test utilities for React component testing against the server REST API
import type { TodoAlpha4 } from '@eddo/core-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type RenderOptions, render } from '@testing-library/react';
import { type ReactElement, type ReactNode } from 'react';

import { AuthProvider } from './hooks/use_auth';
import { DatabaseChangesProvider } from './hooks/use_database_changes';
import { TodoFlyoutProvider } from './hooks/use_todo_flyout';

const defaultTestTodo: Omit<TodoAlpha4, '_id' | '_rev'> = {
  title: 'Test Todo',
  description: '',
  completed: null,
  due: '2025-01-02',
  context: 'test',
  tags: [],
  active: {},
  repeat: null,
  link: null,
  scheduledTime: null,
  scheduledTimeZone: null,
  version: 'alpha4',
};

// Local test todo factory to avoid import issues
export const createTestTodo = (
  overrides: Partial<TodoAlpha4> & { _id: string },
): Omit<TodoAlpha4, '_rev'> => {
  return {
    ...defaultTestTodo,
    ...overrides,
    _id: overrides._id,
    version: 'alpha4',
  };
};

/** Creates an isolated QueryClient per test to avoid state leakage */
const createTestQueryClient = (): QueryClient =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false, // Disable retries in tests
        gcTime: Infinity,
      },
    },
  });

// Test wrapper component that provides auth, changes stream and QueryClient
export const TestWrapper = ({ children }: { children: ReactNode }) => {
  const queryClient = createTestQueryClient();

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <DatabaseChangesProvider>
          <TodoFlyoutProvider>{children}</TodoFlyoutProvider>
        </DatabaseChangesProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
};

/** Renders UI wrapped in the standard test providers */
export const renderWithProviders = (
  ui: ReactElement,
  options?: RenderOptions,
): ReturnType<typeof render> => render(ui, { wrapper: TestWrapper, ...options });

// Create multiple test todos
export const createTestTodos = (
  count: number,
  baseOverrides: Partial<TodoAlpha4> = {},
): Omit<TodoAlpha4, '_rev'>[] => {
  return Array.from({ length: count }, (_, index) =>
    createTestTodo({
      _id: new Date(Date.now() + index).toISOString(),
      title: `Test Todo ${index + 1}`,
      ...baseOverrides,
    }),
  );
};

// Common test data using the shared factory
export const testTodos = {
  completed: createTestTodo({
    _id: '2025-07-12T08:00:00.000Z',
    title: 'Completed Todo',
    completed: '2025-07-12T08:30:00.000Z',
  }),
  active: createTestTodo({
    _id: '2025-07-12T09:00:00.000Z',
    title: 'Active Todo',
    active: { '2025-07-12T09:00:00.000Z': null },
  }),
  withTags: createTestTodo({
    _id: '2025-07-12T10:00:00.000Z',
    title: 'Tagged Todo',
    tags: ['urgent', 'work'],
  }),
  withLink: createTestTodo({
    _id: '2025-07-12T11:00:00.000Z',
    title: 'Todo with Link',
    link: 'https://example.com',
  }),
  repeating: createTestTodo({
    _id: '2025-07-12T12:00:00.000Z',
    title: 'Daily Todo',
    repeat: 1,
  }),
};
