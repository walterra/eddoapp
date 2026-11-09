import type { TodoAlpha4 } from '@eddo/core-shared';
import { describe, expect, it } from 'vitest';

import { planYoutubeImport } from './import_plan';
import { testHistorySource, testWatchEvent } from './import_test_fixtures';

function existingTodo(): TodoAlpha4 {
  const plan = planYoutubeImport({ source: testHistorySource(), events: [testWatchEvent()] }, []);
  return { ...plan.todos[0], _rev: '1-existing' };
}

describe('metadata-only import planning', () => {
  it('creates completed archive todos with no fabricated time tracking or summary', () => {
    const source = testHistorySource();
    const plan = planYoutubeImport(
      {
        source,
        events: [
          testWatchEvent(),
          testWatchEvent(),
          testWatchEvent('abcdefghijk', '2026-11-09T12:00:00.000Z'),
        ],
      },
      [],
    );
    expect(plan.events).toHaveLength(2);
    expect(plan.todos).toHaveLength(1);
    expect(plan.todos[0]).toMatchObject({
      context: 'watch-history',
      completed: '2026-11-09T12:00:00.000Z',
      due: '2026-11-08',
      active: {},
      tags: ['source:youtube'],
      metadata: {
        'youtube:watchCount': '2',
        'youtube:sourceCaptureIds': [source._id],
        'youtube:archiveMode': 'metadata-only',
      },
    });
    expect(plan.todos[0].description).toContain('no transcript or generated summary');
    expect(new Date(plan.todos[0]._id).toISOString()).toBe(plan.todos[0]._id);
  });

  it('produces stable IDs and no todo writes on an identical rerun', () => {
    const original = existingTodo();
    const plan = planYoutubeImport({ source: testHistorySource(), events: [testWatchEvent()] }, [
      original,
    ]);
    expect(plan.todos).toEqual([]);
    expect(plan.unchangedVideos).toBe(1);
    expect(plan.existingVideos).toBe(1);
    expect(existingTodo()._id).toBe(original._id);
  });

  it('preserves edits, completion state, tags, notes, and unrelated metadata', () => {
    const original = {
      ...existingTodo(),
      title: 'User title',
      description: 'User notes',
      completed: null,
      tags: ['custom'],
      metadata: { 'custom:field': 'keep' },
    };
    const plan = planYoutubeImport({ source: testHistorySource(), events: [testWatchEvent()] }, [
      original,
    ]);
    expect(plan.todos[0]).toMatchObject({
      _id: original._id,
      _rev: '1-existing',
      title: 'User title',
      description: 'User notes',
      completed: null,
      tags: ['custom'],
      metadata: { 'custom:field': 'keep', 'youtube:watchCount': '1' },
    });
  });

  it('unions new watches and source references without double counting', () => {
    const original = existingTodo();
    const source = { ...testHistorySource(), _id: 'youtube-history-source:second' };
    const plan = planYoutubeImport(
      {
        source,
        events: [testWatchEvent(), testWatchEvent('abcdefghijk', '2026-11-09T12:00:00.000Z')],
      },
      [original],
    );
    expect(plan.todos[0].metadata).toMatchObject({
      'youtube:watchCount': '2',
      'youtube:firstWatched': '2026-11-08T12:00:00.000Z',
      'youtube:lastWatched': '2026-11-09T12:00:00.000Z',
    });
    expect(plan.todos[0].metadata?.['youtube:sourceCaptureIds']).toHaveLength(2);
  });

  it('rejects duplicate existing external IDs rather than choosing an arbitrary todo', () => {
    const todo = existingTodo();
    expect(() =>
      planYoutubeImport({ source: testHistorySource(), events: [testWatchEvent()] }, [
        todo,
        { ...todo, _id: 'other' },
      ]),
    ).toThrow('Duplicate existing');
  });
});
