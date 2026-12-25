import { fauxAssistantMessage } from '@earendil-works/pi-ai/providers/faux';
import type { DurableRuntime } from '@eddo/assistant-server/runtime';
import type { UrlCleanupDependencies } from '@eddo/assistant-server/url_cleanup_types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDurableRuntime } from './runtime.js';
import { createRuntimeFixture, deferred } from './test_helpers.js';

const source = {
  id: 'todo',
  sourceId: 'source',
  sourceUrl: 'https://example.com',
  title: 'Post',
  markdown: 'Login\nActual post\nFooter',
};
const runtimes: DurableRuntime[] = [];
afterEach(async () => {
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.close()));
});

async function fixture() {
  const fixture = await createRuntimeFixture();
  const dependencies: UrlCleanupDependencies = {
    authorize: vi.fn().mockResolvedValue(undefined),
    next: vi.fn().mockResolvedValueOnce('todo').mockResolvedValue(undefined),
    load: vi.fn().mockResolvedValue(source),
    complete: vi.fn().mockResolvedValue(undefined),
  };
  fixture.options.urlCleanup = dependencies;
  fixture.options.instructions = 'PRIVATE CHAT INSTRUCTIONS NOT FOR CLEANUP';
  return { ...fixture, dependencies };
}

async function open(options: Parameters<typeof openDurableRuntime>[0]): Promise<DurableRuntime> {
  const runtime = await openDurableRuntime(options);
  runtimes.push(runtime);
  return runtime;
}

describe('durable URL cleanup worker', () => {
  it('cleans isolated source content and applies it without chat delivery', async () => {
    const test = await fixture();
    test.provider.setResponses([
      (context) => {
        expect(context.messages).toHaveLength(2);
        expect(JSON.stringify(context.messages)).toContain('Actual post');
        expect(JSON.stringify(context.messages)).not.toContain('PRIVATE CHAT');
        return fauxAssistantMessage('Actual post');
      },
    ]);
    await open(test.options);
    await vi.waitFor(() =>
      expect(test.dependencies.complete).toHaveBeenCalledWith({
        id: 'todo',
        sourceId: 'source',
        markdown: 'Actual post',
      }),
    );
    expect(test.dependencies.authorize).toHaveBeenCalled();
    expect(test.options.send).not.toHaveBeenCalled();
    expect(test.options.project).not.toHaveBeenCalled();
  });

  it('resumes application after restart without another model call', async () => {
    const test = await fixture();
    const gate = deferred();
    vi.mocked(test.dependencies.complete).mockImplementationOnce(() => gate.promise);
    test.provider.setResponses([fauxAssistantMessage('Clean post')]);
    const first = await open(test.options);
    await vi.waitFor(() => expect(test.dependencies.complete).toHaveBeenCalledOnce());
    const closing = first.close();
    gate.resolve();
    await closing;
    await open(await test.reopen());
    await vi.waitFor(() => expect(test.dependencies.complete).toHaveBeenCalledTimes(2));
    expect(test.provider.state.callCount).toBe(1);
    expect(test.dependencies.load).toHaveBeenCalledOnce();
  });

  it('marks incomplete output as failed rather than saving partial or raw content', async () => {
    const test = await fixture();
    test.provider.setResponses([fauxAssistantMessage('Partial post', { stopReason: 'length' })]);
    await open(test.options);
    await vi.waitFor(() =>
      expect(test.dependencies.complete).toHaveBeenCalledWith({ id: 'todo', sourceId: 'source' }),
    );
  });
});
