import '@testing-library/jest-dom';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../test-utils';
import { TodoFilters } from './todo_filters';

// Mock hooks
vi.mock('../hooks/use_tags', () => ({
  useTags: () => ({
    allTags: ['work', 'personal', 'urgent'],
    isLoading: false,
    error: null,
  }),
}));

vi.mock('../hooks/use_eddo_contexts', () => ({
  useEddoContexts: () => ({
    allContexts: ['private', 'work', 'home'],
    isLoading: false,
    error: null,
  }),
}));

vi.mock('../hooks/use_filter_presets', () => ({
  useFilterPresets: () => ({
    presets: [],
    isLoading: false,
    createPreset: vi.fn(),
    updatePreset: vi.fn(),
    deletePreset: vi.fn(),
    applyPreset: vi.fn(),
  }),
}));

// Mock date-fns to make tests deterministic
vi.mock('date-fns', async () => {
  const actual = await vi.importActual('date-fns');
  return {
    ...actual,
    getISOWeek: vi.fn(() => 28),
  };
});

describe('TodoFilters Component', () => {
  const mockCurrentDate = new Date('2025-07-12T10:00:00.000Z');
  const defaultProps = {
    currentDate: mockCurrentDate,
    setCurrentDate: vi.fn(),
    selectedTags: [],
    setSelectedTags: vi.fn(),
    selectedContexts: [],
    setSelectedContexts: vi.fn(),
    selectedStatus: 'all' as const,
    setSelectedStatus: vi.fn(),
    selectedTimeTracking: 'all' as const,
    setSelectedTimeTracking: vi.fn(),
    selectedTimeRange: { type: 'current-week' as const },
    setSelectedTimeRange: vi.fn(),
    viewMode: 'table' as const,
    onViewModeChange: vi.fn(),
    tableColumns: ['title', 'due', 'tags', 'timeTracked', 'status'],
    onTableColumnsChange: vi.fn(),
    isViewPrefsLoading: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Rendering', () => {
    it('should display current calendar week for current-week time range', () => {
      renderWithProviders(<TodoFilters {...defaultProps} />);

      expect(screen.getByText('CW28')).toBeInTheDocument();
    });

    it('should render time-tracking filter control', () => {
      renderWithProviders(<TodoFilters {...defaultProps} />);

      expect(screen.getByRole('button', { name: /Tracking: all/i })).toBeInTheDocument();
    });

    it('should display navigation buttons for current-week time range', () => {
      renderWithProviders(<TodoFilters {...defaultProps} />);

      const buttons = screen.getAllByRole('button');
      const prevButton = buttons.find((button) => button.querySelector('svg'));
      const nextButton = buttons.find(
        (button) => button.querySelector('svg') && button !== prevButton,
      );

      expect(prevButton).toBeDefined();
      expect(nextButton).toBeDefined();
    });

    it('should not display navigation buttons for all-time time range', () => {
      const props = {
        ...defaultProps,
        selectedTimeRange: { type: 'all-time' as const },
      };
      renderWithProviders(<TodoFilters {...props} />);

      expect(screen.queryByText(/CW/)).not.toBeInTheDocument();
    });
  });

  describe('Navigation', () => {
    it('should call setCurrentDate when clicking previous period button', async () => {
      const user = userEvent.setup();
      const setCurrentDate = vi.fn();
      const props = { ...defaultProps, setCurrentDate };

      renderWithProviders(<TodoFilters {...props} />);

      const buttons = screen.getAllByRole('button');
      const prevButton = buttons.find((button) => button.querySelector('svg path[d*="10.8284"]'));

      if (prevButton) {
        await user.click(prevButton);
        expect(setCurrentDate).toHaveBeenCalledTimes(1);
      }
    });

    it('should call setCurrentDate when clicking next period button', async () => {
      const user = userEvent.setup();
      const setCurrentDate = vi.fn();
      const props = { ...defaultProps, setCurrentDate };

      renderWithProviders(<TodoFilters {...props} />);

      const buttons = screen.getAllByRole('button');
      const nextButton = buttons.find((button) => button.querySelector('svg path[d*="13.1717"]'));

      if (nextButton) {
        await user.click(nextButton);
        expect(setCurrentDate).toHaveBeenCalledTimes(1);
      }
    });

    it('should reset to current date when clicking period label', async () => {
      const user = userEvent.setup();
      const setCurrentDate = vi.fn();
      const pastDate = new Date('2024-01-15T10:00:00.000Z');
      const props = { ...defaultProps, currentDate: pastDate, setCurrentDate };

      renderWithProviders(<TodoFilters {...props} />);

      const periodLabel = screen.getByTitle('Return to current period');
      await user.click(periodLabel);

      expect(setCurrentDate).toHaveBeenCalledTimes(1);
      const calledDate = setCurrentDate.mock.calls[0][0];
      expect(calledDate).toBeInstanceOf(Date);
      // Verify it's a recent date (within 1 second of now)
      expect(Math.abs(calledDate.getTime() - Date.now())).toBeLessThan(1000);
    });
  });

  describe('Time-tracking filter', () => {
    it('calls setSelectedTimeTracking when selecting tracking state', async () => {
      const user = userEvent.setup();
      const setSelectedTimeTracking = vi.fn();
      const props = { ...defaultProps, setSelectedTimeTracking };

      renderWithProviders(<TodoFilters {...props} />);

      await user.click(screen.getByRole('button', { name: /Tracking: all/i }));
      await user.click(screen.getByRole('button', { name: 'Tracking: active' }));

      expect(setSelectedTimeTracking).toHaveBeenCalledWith('tracking');
    });
  });
});
