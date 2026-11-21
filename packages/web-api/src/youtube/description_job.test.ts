import type { TodoAlpha4 } from '@eddo/core-shared';
import { describe, expect, it, vi } from 'vitest';

import { parseDescriptionCapture } from './description_enrichment';
import {
  checkpointDescriptionCapture,
  runDescriptionJob,
  type DescriptionJobDependencies,
  type YoutubeDescriptionJob,
} from './description_job';
import { YoutubeReaderError } from './description_reader';
import { planYoutubeImport } from './import_plan';
import { testHistorySource, testWatchEvent } from './import_test_fixtures';

function fixture(count = 1) {
  const events = Array.from({ length: count }, (_, index) => testWatchEvent(`abcdefghij${index}`));
  const docs = planYoutubeImport({ source: testHistorySource(), events }, []).todos;
  const todos = new Map(docs.map((doc) => [doc._id, { ...doc, _rev: '1-current' } as TodoAlpha4]));
  const captures = new Map<string, ReturnType<typeof parseDescriptionCapture>>();
  const job: YoutubeDescriptionJob = {
    _id: 'job',
    version: 'youtube_description_job_alpha1',
    month: '2026-11',
    timezone: 'Europe/Vienna',
    sourceId: 'source',
    targets: docs.map((doc) => ({
      todoId: doc._id,
      videoId: String(doc.metadata?.['youtube:videoId']),
    })),
    tokenBudget: 200_000,
    accountedTokens: 0,
    reportedTokens: 0,
    requestCount: 0,
    state: 'running',
    results: {},
  };
  const saveJob = vi.fn(async () => undefined);
  const read = vi.fn(async (videoId: string) =>
    parseDescriptionCapture(
      {
        code: 200,
        data: {
          content: 'Publisher description with enough source text to archive useful information.',
          usage: { tokens: 4000, outputTokens: 100 },
        },
      },
      videoId,
      'now',
    ),
  );
  const saveTodo = vi.fn(async (todo: TodoAlpha4) => {
    todos.set(todo._id, todo);
    return true;
  });
  const deps: DescriptionJobDependencies = {
    authorize: vi.fn(async () => undefined),
    getTodo: async (id) => todos.get(id) ?? null,
    saveTodo,
    saveJob,
    saveCapture: async (capture) => {
      captures.set(capture._id, capture);
    },
    getCapture: async (id) => captures.get(id)!,
    read,
    pause: vi.fn(async () => undefined),
    progress: vi.fn(),
  };
  return { job, deps, todos, captures, saveJob, read, saveTodo };
}

describe('bounded resumable description enrichment', () => {
  it('reserves usage before provider calls, archives before application, and skips reruns', async () => {
    const test = fixture();
    test.read.mockImplementationOnce(async (id) => {
      expect(test.job.accountedTokens).toBe(4000);
      expect(test.job.results[id].status).toBe('requesting');
      expect(test.saveJob).toHaveBeenCalled();
      return parseDescriptionCapture(
        {
          code: 200,
          data: {
            content: 'A sufficiently long publisher explanation about this video and its chapters.',
            usage: { tokens: 4000, outputTokens: 100 },
          },
        },
        id,
        'now',
      );
    });
    await runDescriptionJob(test.job, test.deps);
    expect(test.job).toMatchObject({
      state: 'completed',
      accountedTokens: 4000,
      reportedTokens: 4000,
      requestCount: 1,
    });
    expect(test.captures.size).toBe(1);
    expect([...test.todos.values()][0].description).toContain('Publisher description');
    await runDescriptionJob(test.job, test.deps);
    expect(test.read).toHaveBeenCalledOnce();
    expect(test.saveTodo).toHaveBeenCalledOnce();
  });

  it('stops before a request that would exceed the budget', async () => {
    const test = fixture(2);
    test.job.tokenBudget = 4000;
    await runDescriptionJob(test.job, test.deps);
    expect(test.job.state).toBe('paused-budget');
    expect(test.read).toHaveBeenCalledOnce();
    expect(Object.keys(test.job.results)).toHaveLength(1);
  });

  it('keeps a conservative reservation for failed or uncertain requests', async () => {
    const test = fixture();
    test.read.mockRejectedValueOnce(new Error('unknown provider failure'));
    await runDescriptionJob(test.job, test.deps);
    expect(test.job.accountedTokens).toBe(4000);
    expect(Object.values(test.job.results)[0].status).toBe('failed');
    expect(test.saveTodo).not.toHaveBeenCalled();
  });

  it('pauses immediately on authentication, billing, authorization, or rate-limit failures', async () => {
    for (const code of [401, 402, 403, 429]) {
      const test = fixture(2);
      test.read.mockRejectedValueOnce(new YoutubeReaderError(code));
      await runDescriptionJob(test.job, test.deps);
      expect(test.job.state).toBe('paused-provider');
      expect(test.read).toHaveBeenCalledOnce();
    }
  });

  it('pauses after three consecutive extraction failures', async () => {
    const test = fixture(4);
    test.read.mockRejectedValue(new YoutubeReaderError(422));
    await runDescriptionJob(test.job, test.deps);
    expect(test.job.state).toBe('paused-quality');
    expect(test.read).toHaveBeenCalledTimes(3);
  });

  it('does not contact Jina for user-edited descriptions or missing todos', async () => {
    const test = fixture(2);
    test.todos.get(test.job.targets[0].todoId)!.description = 'User notes';
    test.todos.delete(test.job.targets[1].todoId);
    await runDescriptionJob(test.job, test.deps);
    expect(test.read).not.toHaveBeenCalled();
    expect(Object.values(test.job.results).map((value) => value.status)).toEqual([
      'skipped-edited',
      'skipped-missing',
    ]);
  });

  it('resumes an archived capture without another provider call', async () => {
    const test = fixture();
    const target = test.job.targets[0];
    const capture = await test.read(target.videoId);
    test.captures.set(capture._id, capture);
    test.job.results[target.videoId] = { status: 'captured', captureId: capture._id };
    test.read.mockClear();
    await runDescriptionJob(test.job, test.deps);
    expect(test.read).not.toHaveBeenCalled();
    expect(test.job.results[target.videoId].status).toBe('completed');
  });

  it('does not retry an ambiguous request left in flight after a crash', async () => {
    const test = fixture();
    test.job.results[test.job.targets[0].videoId] = { status: 'requesting' };
    await runDescriptionJob(test.job, test.deps);
    expect(test.read).not.toHaveBeenCalled();
  });

  it('preserves concurrent edits and archives their capture separately', async () => {
    const test = fixture();
    test.saveTodo.mockResolvedValueOnce(false);
    await runDescriptionJob(test.job, test.deps);
    expect(Object.values(test.job.results)[0].status).toBe('skipped-conflict');
    expect(test.captures.size).toBe(1);
  });

  it('reuses already-paid pilot captures without charging another request', async () => {
    const test = fixture();
    const capture = await test.read(test.job.targets[0].videoId);
    test.read.mockClear();
    test.job.accountedTokens = 16_000;
    await checkpointDescriptionCapture(test.job, test.job.targets[0], capture, test.deps);
    await runDescriptionJob(test.job, test.deps);
    expect(test.read).not.toHaveBeenCalled();
    expect(test.job.accountedTokens).toBe(16_000);
  });
});
