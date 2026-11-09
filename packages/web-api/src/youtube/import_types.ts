import type { TodoAlpha4 } from '@eddo/core-shared';

import type { YoutubeWatchEvent } from './takeout';

export interface YoutubeImportEvent extends YoutubeWatchEvent {
  channelUrl?: string;
}

export interface YoutubeEventDocument extends YoutubeImportEvent {
  _id: string;
  _rev?: string;
  version: 'youtube_watch_event_alpha1';
  sourceId: string;
}

export interface YoutubeHistorySource {
  _id: string;
  _rev?: string;
  version: 'youtube_history_source_alpha1';
  ownerChannelId: string;
  archiveName: string;
  entryPath: string;
  sha256: string;
  skipped: number;
  records: number;
  _attachments: Record<string, YoutubeSourceAttachment>;
}

interface YoutubeSourceAttachment {
  content_type: string;
  data: string;
}

export interface YoutubeImportData {
  source: YoutubeHistorySource;
  events: YoutubeImportEvent[];
}

export interface YoutubeImportTodo extends Omit<TodoAlpha4, '_rev'> {
  _rev?: string;
}

export interface YoutubeImportPlan {
  source: YoutubeHistorySource;
  events: YoutubeEventDocument[];
  todos: YoutubeImportTodo[];
  existingVideos: number;
  unchangedVideos: number;
}

/** Reports bounded import errors without database credentials or raw archive contents. */
export class YoutubeImportError extends Error {
  readonly name = 'YoutubeImportError';
}
