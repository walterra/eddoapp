/**
 * Tests for TagsPopover component
 */
import '@testing-library/jest-dom';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestTodo, renderWithProviders } from '../test-utils';
import { TagsPopover } from './tags_popover';

// Mock the useTags hook
vi.mock('../hooks/use_tags', () => ({
  useTags: () => ({
    allTags: ['work', 'personal', 'urgent', 'gtd:next'],
    isLoading: false,
    error: null,
  }),
}));

// Mock useAuditLog to avoid AuthProvider dependency
vi.mock('../hooks/use_audit_log', () => ({
  useAuditLog: () => ({
    logAudit: vi.fn(),
  }),
}));

// Mock the InlineTagInput to simplify testing
vi.mock('./tags_popover_input', () => ({
  InlineTagInput: ({
    onChange,
    tags,
    autoFocus: _autoFocus,
    suggestions: _suggestions,
  }: {
    onChange: (tags: string[]) => void;
    tags: string[];
    autoFocus?: boolean;
    suggestions?: string[];
  }) => (
    <div data-testid="inline-tag-input">
      <input
        data-testid="tag-input-field"
        onChange={(e) => {
          const value = e.target.value;
          const newTags = value
            ? value
                .split(',')
                .map((tag) => tag.trim())
                .filter(Boolean)
            : [];
          onChange(newTags);
        }}
        placeholder="Add tags..."
        value={tags.join(',')}
      />
    </div>
  ),
}));

/** Creates a successful JSON fetch response */
const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    status: 200,
  });

/** Returns PUT calls to the todo API from a fetch mock */
const putCalls = (fetchMock: ReturnType<typeof vi.fn>): string[] =>
  fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
    .map(([, init]) => String((init as RequestInit).body));

describe('TagsPopover', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('rendering', () => {
    it('should render tags when todo has tags', () => {
      const todo = {
        ...createTestTodo({ _id: '2025-01-15T10:00:00.000Z' }),
        _rev: '1-abc',
        tags: ['work', 'urgent'],
      };

      renderWithProviders(<TagsPopover todo={todo} />);

      expect(screen.getByText('work')).toBeInTheDocument();
      expect(screen.getByText('urgent')).toBeInTheDocument();
    });

    it('should render placeholder when todo has no tags', () => {
      const todo = {
        ...createTestTodo({ _id: '2025-01-15T10:00:00.000Z' }),
        _rev: '1-abc',
        tags: [],
      };

      renderWithProviders(<TagsPopover todo={todo} />);

      expect(screen.getByText('Add tags...')).toBeInTheDocument();
    });

    it('should show +N indicator when more than 3 tags', () => {
      const todo = {
        ...createTestTodo({ _id: '2025-01-15T10:00:00.000Z' }),
        _rev: '1-abc',
        tags: ['tag1', 'tag2', 'tag3', 'tag4', 'tag5'],
      };

      renderWithProviders(<TagsPopover todo={todo} />);

      expect(screen.getByText('tag1')).toBeInTheDocument();
      expect(screen.getByText('tag2')).toBeInTheDocument();
      expect(screen.getByText('tag3')).toBeInTheDocument();
      expect(screen.getByText('+2')).toBeInTheDocument();
    });
  });

  describe('interactions', () => {
    it('should open popover when clicked', async () => {
      const todo = {
        ...createTestTodo({ _id: '2025-01-15T10:00:00.000Z' }),
        _rev: '1-abc',
        tags: ['work'],
      };

      renderWithProviders(<TagsPopover todo={todo} />);

      const trigger = screen.getByTitle('Edit tags');
      fireEvent.click(trigger);

      await waitFor(() => {
        expect(screen.getByTestId('inline-tag-input')).toBeInTheDocument();
      });
    });

    it('should close popover on escape key', async () => {
      const todo = {
        ...createTestTodo({ _id: '2025-01-15T10:00:00.000Z' }),
        _rev: '1-abc',
        tags: ['work'],
      };

      renderWithProviders(<TagsPopover todo={todo} />);

      const trigger = screen.getByTitle('Edit tags');
      fireEvent.click(trigger);

      await waitFor(() => {
        expect(screen.getByTestId('inline-tag-input')).toBeInTheDocument();
      });

      fireEvent.keyDown(document, { key: 'Escape' });

      await waitFor(() => {
        expect(screen.queryByTestId('inline-tag-input')).not.toBeInTheDocument();
      });
    });

    it('should call mutation when tags change on close', async () => {
      const todo = {
        ...createTestTodo({ _id: '2025-01-15T10:00:00.000Z' }),
        _rev: '1-abc',
        tags: ['work'],
      };
      const fetchMock = vi
        .fn()
        .mockResolvedValue(jsonResponse({ ...todo, tags: ['work', 'newtag'] }));
      vi.stubGlobal('fetch', fetchMock);

      renderWithProviders(<TagsPopover todo={todo} />);

      const trigger = screen.getByTitle('Edit tags');
      fireEvent.click(trigger);

      await waitFor(() => {
        expect(screen.getByTestId('inline-tag-input')).toBeInTheDocument();
      });

      // Change tags in the input
      const input = screen.getByTestId('tag-input-field');
      fireEvent.change(input, { target: { value: 'work,newtag' } });

      // Close popover by pressing escape
      fireEvent.keyDown(document, { key: 'Escape' });

      await waitFor(() => {
        const bodies = putCalls(fetchMock);
        expect(bodies).toHaveLength(1);
        expect(JSON.parse(bodies[0]!)).toMatchObject({ tags: ['work', 'newtag'] });
      });
    });

    it('should not save if tags unchanged', async () => {
      const todo = {
        ...createTestTodo({ _id: '2025-01-15T10:00:00.000Z' }),
        _rev: '1-abc',
        tags: ['work'],
      };
      const fetchMock = vi.fn().mockResolvedValue(jsonResponse(todo));
      vi.stubGlobal('fetch', fetchMock);

      renderWithProviders(<TagsPopover todo={todo} />);

      const trigger = screen.getByTitle('Edit tags');
      fireEvent.click(trigger);

      await waitFor(() => {
        expect(screen.getByTestId('inline-tag-input')).toBeInTheDocument();
      });

      // Close without making changes
      fireEvent.keyDown(document, { key: 'Escape' });

      await waitFor(() => {
        expect(screen.queryByTestId('inline-tag-input')).not.toBeInTheDocument();
      });

      // No todo update should have been sent since tags didn't change
      expect(putCalls(fetchMock)).toHaveLength(0);
    });
  });
});
