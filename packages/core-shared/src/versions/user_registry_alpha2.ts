import isNil from 'lodash-es/isNil';

import { type ThemePreference, type ViewMode } from '../types/ui-preferences';
import { UserRegistryEntryAlpha1 } from './user_registry_alpha1';

type UnknownObject = Record<string, unknown> | { [key: string]: unknown };

export type { ThemePreference };

/** RSS feed configuration */
export interface RssFeedConfig {
  /** Original URL provided by user */
  url: string;
  /** Discovered/resolved feed URL */
  feedUrl: string;
  /** Feed title (from autodiscovery or feed itself) */
  title?: string;
  /** Whether this feed is enabled for sync */
  enabled: boolean;
  /** ISO timestamp when feed was added */
  addedAt: string;
}

/** Email authentication provider type */
export type EmailProvider = 'gmail' | 'imap';

/** Date handling mode for filter presets */
export type FilterPresetDateMode = 'relative' | 'fixed';

/** Time range type for filter presets */
export type FilterPresetTimeRangeType =
  'current-day' | 'current-week' | 'current-month' | 'current-year' | 'all-time' | 'custom';

/** Time range configuration for filter presets */
export interface FilterPresetTimeRange {
  type: FilterPresetTimeRangeType;
  startDate?: string;
  endDate?: string;
}

/** Completion status for filter presets */
export type FilterPresetStatus = 'all' | 'completed' | 'incomplete';

/** Time tracking state for filter presets */
export type FilterPresetTimeTrackingStatus = 'all' | 'tracking' | 'not-tracking';

/** Saved filter preset configuration */
export interface FilterPreset {
  id: string;
  name: string;
  selectedTags: string[];
  selectedContexts: string[];
  selectedStatus: FilterPresetStatus;
  selectedTimeTracking?: FilterPresetTimeTrackingStatus;
  selectedTimeRange: FilterPresetTimeRange;
  dateMode: FilterPresetDateMode;
  savedDate?: string;
  createdAt: string;
}

/** AI provider API keys for chat agent */
export interface AiProviderKeys {
  anthropicApiKey?: string;
  openaiApiKey?: string;
  geminiApiKey?: string;
}

/** Email sync configuration */
export interface EmailSyncConfig {
  /** Authentication provider (gmail for OAuth, imap for credentials) */
  provider: EmailProvider;
  /** Gmail OAuth refresh token (for provider: 'gmail') */
  oauthRefreshToken?: string;
  /** Gmail email address (set during OAuth) */
  oauthEmail?: string;
  /** IMAP host (for provider: 'imap') */
  imapHost?: string;
  /** IMAP port (for provider: 'imap', default: 993) */
  imapPort?: number;
  /** IMAP username (for provider: 'imap') */
  imapUser?: string;
  /** IMAP password (for provider: 'imap') */
  imapPassword?: string;
}

export interface UserPreferences {
  dailyBriefing: boolean;
  briefingTime?: string; // HH:MM format, defaults to 07:00
  printBriefing?: boolean; // Enable/disable thermal printer output
  dailyRecap: boolean;
  recapTime?: string; // HH:MM format, defaults to 18:00
  printRecap?: boolean; // Enable/disable thermal printer output for recap
  timezone?: string; // Future timezone support
  theme?: ThemePreference; // UI theme preference, defaults to system
  viewMode?: ViewMode; // Todo view preference, defaults to kanban
  tableColumns?: string[]; // Selected columns for table view
  activitySidebarOpen?: boolean; // Activity sidebar visibility state
  assistantSidebarOpen?: boolean; // Shared assistant sidebar visibility state
  chatSidebarOpen?: boolean; // Chat sidebar visibility state (docked mode)
  chatSidebarSessionId?: string; // Selected session ID for chat sidebar
  selectedTags?: string[]; // Filter: selected tags
  selectedContexts?: string[]; // Filter: selected contexts
  selectedStatus?: 'all' | 'completed' | 'incomplete'; // Filter: completion status
  selectedTimeTracking?: 'all' | 'tracking' | 'not-tracking'; // Filter: active time tracking state
  selectedTimeRange?: {
    type: 'current-day' | 'current-week' | 'current-month' | 'current-year' | 'all-time' | 'custom';
    startDate?: string;
    endDate?: string;
  }; // Filter: time range
  currentDate?: string; // Filter: current date for navigation (ISO string)
  githubSync?: boolean; // Enable/disable GitHub issue sync
  githubToken?: string | null; // GitHub Personal Access Token (encrypted in production)
  githubSyncInterval?: number; // Minutes between syncs, defaults to 60
  githubSyncTags?: string[]; // Tags to add to synced issues, defaults to ["github", "gtd:next"]
  githubLastSync?: string; // ISO timestamp of last successful sync
  githubSyncStartedAt?: string; // ISO timestamp when sync was first enabled (max lookback)
  // RSS Sync
  rssSync?: boolean; // Enable/disable RSS feed sync
  rssFeeds?: RssFeedConfig[]; // Array of subscribed feeds
  rssSyncInterval?: number; // Minutes between syncs, defaults to 60
  rssSyncTags?: string[]; // Tags to add to synced items, defaults to ["gtd:someday", "source:rss"]
  rssLastSync?: string; // ISO timestamp of last successful sync
  // Email Sync
  emailSync?: boolean; // Enable/disable email sync
  emailConfig?: EmailSyncConfig; // Email authentication configuration
  emailFolder?: string; // IMAP folder to sync from, defaults to "eddo"
  emailSyncInterval?: number; // Minutes between syncs, defaults to 15
  emailSyncTags?: string[]; // Tags to add to synced emails, defaults to ["source:email", "gtd:next"]
  emailLastSync?: string; // ISO timestamp of last successful sync
  emailSyncError?: string; // Error message if sync failed (e.g., OAuth token expired)
  // Filter Presets
  filterPresets?: FilterPreset[]; // Saved filter preset configurations
  // AI Provider Keys
  aiProviderKeys?: AiProviderKeys; // API keys for chat agent (Anthropic, OpenAI, Gemini)
  // MCP API Key
  mcpApiKey?: string | null; // API key for MCP access
  mcpApiKeySetAt?: string; // ISO timestamp when key was set
}

/** Server-only YouTube authorization, excluded from profile and preference responses. */
export interface YoutubeHistoryOAuth {
  encryptedRefreshToken: string;
  connectedAt: string;
  consentExpiresAt?: string;
}

export interface UserRegistryEntryAlpha2 extends Omit<UserRegistryEntryAlpha1, 'version'> {
  youtubeHistoryOAuth?: YoutubeHistoryOAuth | null;
  preferences: UserPreferences;
  version: 'alpha2';
}

export function isUserRegistryEntryAlpha2(arg: unknown): arg is UserRegistryEntryAlpha2 {
  return (
    typeof arg === 'object' &&
    !isNil(arg) &&
    'version' in arg &&
    (arg as UnknownObject).version === 'alpha2'
  );
}

export function createDefaultUserPreferences(): UserPreferences {
  return {
    dailyBriefing: false,
    briefingTime: '07:00',
    printBriefing: false,
    dailyRecap: false,
    recapTime: '18:00',
    printRecap: false,
    timezone: undefined,
    theme: 'system',
    viewMode: 'kanban',
    tableColumns: ['title', 'due', 'tags', 'timeTracked', 'status'],
    activitySidebarOpen: false,
    assistantSidebarOpen: false,
    chatSidebarOpen: false,
    chatSidebarSessionId: undefined,
    selectedTags: [],
    selectedContexts: [],
    selectedStatus: 'all',
    selectedTimeTracking: 'all',
    selectedTimeRange: { type: 'current-week' },
    currentDate: undefined,
    githubSync: false,
    githubToken: null,
    githubSyncInterval: 60,
    githubSyncTags: ['github', 'gtd:next'],
    githubLastSync: undefined,
    githubSyncStartedAt: undefined,
    rssSync: false,
    rssFeeds: [],
    rssSyncInterval: 60,
    rssSyncTags: ['gtd:someday', 'source:rss'],
    rssLastSync: undefined,
    emailSync: false,
    emailConfig: undefined,
    emailFolder: 'eddo',
    emailSyncInterval: 15,
    emailSyncTags: ['source:email', 'gtd:next'],
    emailLastSync: undefined,
    mcpApiKey: null,
    mcpApiKeySetAt: undefined,
  };
}
