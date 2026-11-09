import type { TodoAlpha4 } from '@eddo/core-shared';
import { createHash } from 'node:crypto';

import {
  YoutubeImportError,
  type YoutubeHistorySource,
  type YoutubeImportData,
  type YoutubeImportEvent,
  type YoutubeImportPlan,
  type YoutubeImportTodo,
} from './import_types';

/** Groups exact watch events while retaining separate rewatch timestamps. */
function groupEvents(events: readonly YoutubeImportEvent[]): Map<string, YoutubeImportEvent[]> {
  const groups = new Map<string, YoutubeImportEvent[]>();
  const seen = new Set<string>();
  for (const event of events) {
    if (seen.has(event.eventId)) continue;
    seen.add(event.eventId);
    const group = groups.get(event.externalId) ?? [];
    group.push(event);
    groups.set(event.externalId, group);
  }
  for (const group of groups.values()) group.sort((a, b) => a.watchedAt.localeCompare(b.watchedAt));
  return groups;
}

/** Merges only import-owned metadata, preserving user-authored todo fields. */
function watchMetadata(
  events: readonly YoutubeImportEvent[],
  source: YoutubeHistorySource,
  existing?: TodoAlpha4,
): NonNullable<TodoAlpha4['metadata']> {
  const previous = existing?.metadata?.['youtube:watchedAt'];
  const oldTimes = Array.isArray(previous) ? previous : [];
  const watchedAt = [...new Set([...oldTimes, ...events.map((event) => event.watchedAt)])].sort();
  const latest = events[events.length - 1];
  const previousSources = existing?.metadata?.['youtube:sourceCaptureIds'];
  const sources = Array.isArray(previousSources) ? previousSources : [];
  return {
    ...existing?.metadata,
    'youtube:videoId': latest.videoId,
    'youtube:sourceOwnerChannelId': source.ownerChannelId,
    'youtube:sourceCaptureIds': [...new Set([...sources, source._id])].sort(),
    'youtube:watchedAt': watchedAt,
    'youtube:firstWatched': watchedAt[0],
    'youtube:lastWatched': watchedAt[watchedAt.length - 1],
    'youtube:watchCount': String(watchedAt.length),
    'youtube:archiveMode': 'metadata-only',
    ...(latest.channel ? { 'youtube:channel': latest.channel } : {}),
    ...(latest.channelUrl ? { 'youtube:channelUrl': latest.channelUrl } : {}),
  };
}

/** Allocates a stable ISO document ID without claiming millisecond playback precision. */
function archiveTodo(events: readonly YoutubeImportEvent[]): YoutubeImportTodo {
  const first = events[0];
  const latest = events[events.length - 1];
  const offset =
    parseInt(createHash('sha256').update(first.videoId).digest('hex').slice(0, 6), 16) % 1000;
  return {
    _id: new Date(Date.parse(first.watchedAt) + offset).toISOString(),
    version: 'alpha4',
    title: latest.title,
    context: 'watch-history',
    description:
      'YouTube watch-history archive. Metadata only; no transcript or generated summary.\n\nA watch event does not establish full-video completion or viewing duration.',
    due: first.watchedAt.slice(0, 10),
    completed: latest.watchedAt,
    active: {},
    repeat: null,
    scheduledTime: null,
    scheduledTimeZone: null,
    externalId: first.externalId,
    link: first.url,
    tags: ['source:youtube'],
  };
}

/** Plans deterministic account-scoped writes without performing network operations. */
export function planYoutubeImport(
  data: YoutubeImportData,
  existing: readonly TodoAlpha4[],
): YoutubeImportPlan {
  const groups = groupEvents(data.events);
  const byExternalId = new Map<string, TodoAlpha4>();
  for (const todo of existing) {
    if (!todo.externalId) continue;
    if (byExternalId.has(todo.externalId))
      throw new YoutubeImportError(
        'Duplicate existing YouTube external IDs; resolve before importing',
      );
    byExternalId.set(todo.externalId, todo);
  }
  const plan: YoutubeImportPlan = {
    source: data.source,
    events: [],
    todos: [],
    existingVideos: 0,
    unchangedVideos: 0,
  };
  const ids = new Set<string>();
  for (const [externalId, events] of groups) {
    const previous = byExternalId.get(externalId);
    const todo = previous ?? archiveTodo(events);
    if (ids.has(todo._id))
      throw new YoutubeImportError('Archive document ID collision; import aborted');
    ids.add(todo._id);
    const metadata = watchMetadata(events, data.source, previous);
    plan.events.push(
      ...events.map((event) => ({
        ...event,
        _id: event.eventId,
        version: 'youtube_watch_event_alpha1' as const,
        sourceId: data.source._id,
      })),
    );
    if (previous) plan.existingVideos++;
    if (previous && JSON.stringify(previous.metadata) === JSON.stringify(metadata))
      plan.unchangedVideos++;
    else plan.todos.push({ ...todo, metadata });
  }
  return plan;
}
