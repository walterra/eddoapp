// Test utilities for React component testing with real PouchDB
import type { TodoAlpha4 } from '@eddo/core-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type RenderOptions, render } from '@testing-library/react';
import { type ReactElement, type ReactNode } from 'react';

import { AuthProvider } from './hooks/use_auth';
import { DatabaseChangesProvider } from './hooks/use_database_changes';
import { TodoFlyoutProvider } from './hooks/use_todo_flyout';
import { PouchDbContext, type PouchDbContextType } from './pouch_db_types';
import { createTestPouchDb } from './test-setup';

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

// Test wrapper component that provides PouchDB context and QueryClient
export const TestWrapper = ({
  children,
  testDb,
}: {
  children: ReactNode;
  testDb?: PouchDbContextType;
}) => {
  const { contextValue } = testDb ? { contextValue: testDb } : createTestPouchDb();

  // Create a new QueryClient for each test to avoid state leakage
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false, // Disable retries in tests
        gcTime: Infinity,
      },
    },
  });

  return (
    <QueryClientProvider client={queryClient}>
      <PouchDbContext.Provider value={contextValue}>
        <AuthProvider>
          <DatabaseChangesProvider>
            <TodoFlyoutProvider>{children}</TodoFlyoutProvider>
          </DatabaseChangesProvider>
        </AuthProvider>
      </PouchDbContext.Provider>
    </QueryClientProvider>
  );
};

// Custom render function with real PouchDB context
export const renderWithPouchDb = (
  ui: ReactElement,
  options?: RenderOptions & { testDb?: PouchDbContextType },
): ReturnType<typeof render> => {
  const { testDb, ...renderOptions } = options || {};

  return render(ui, {
    wrapper: ({ children }) => <TestWrapper testDb={testDb}>{children}</TestWrapper>,
    ...renderOptions,
  });
};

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

// Helper to populate database with test data
export const populateTestDatabase = async (
  db: PouchDB.Database,
  todos: Omit<TodoAlpha4, '_rev'>[],
) => {
  for (const todo of todos) {
    await db.put(todo);
  }
};

// Helper to setup design documents for testing
export const setupTestDesignDocuments = async (_db: PouchDB.Database) => {
  // For testing, we can skip design document setup
  // or import the actual ensureDesignDocuments function if needed
  console.log('Design documents setup skipped in tests');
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
