import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import type { DurableRuntime } from '@eddo/assistant-server/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDurableRuntime } from './runtime.js';
import { createRuntimeFixture, createTestInput, deferred } from './test_helpers.js';

vi.mock('../utils/user-lookup.js', () => ({
  lookupUserByTelegramId: vi.fn().mockResolvedValue({
    username: 'alice',
    preferences: { mcpApiKey: 'secret', dailyBriefing: true },
  }),
}));

const runtimes: DurableRuntime[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(runtimes.splice(0).map((runtime) => runtime.close()));
});

async function open(options: Parameters<typeof openDurableRuntime>[0]): Promise<DurableRuntime> {
  const runtime = await openDurableRuntime(options);
  runtimes.push(runtime);
  return runtime;
}

function toolFixture() {
  return createRuntimeFixture().then((fixture) => {
    fixture.options.client.tools = [
      {
        name: 'getTodo',
        description: 'Read todo',
        inputSchema: { type: 'object', properties: {} },
      },
    ];
    fixture.options.client.invoke = vi.fn().mockResolvedValue('Current todo');
    return fixture;
  });
}

describe('interactive liveness', () => {
  it('delivers after slow generation passes the old execution and delivery deadlines', async () => {
    const fixture = await toolFixture();
    const start = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    fixture.provider.setResponses([
      () => {
        clock.mockReturnValue(start + 2 * 60 * 60 * 1000);
        return fauxAssistantMessage(fauxToolCall('getTodo', {}), { stopReason: 'toolUse' });
      },
      fauxAssistantMessage('Finished after two hours'),
    ]);
    const runtime = await open(fixture.options);
    expect(await runtime.execute(createTestInput({ deadline: start + 300_000 }))).toBe(
      'Finished after two hours',
    );
    expect(fixture.options.client.invoke).toHaveBeenCalledOnce();
    expect(fixture.options.send).toHaveBeenCalledOnce();
  });

  it('recovers interrupted work after its legacy deadline', async () => {
    const fixture = await toolFixture();
    const gate = deferred();
    fixture.options.client.invoke = vi
      .fn()
      .mockImplementationOnce(() => gate.promise)
      .mockResolvedValue('Recovered');
    fixture.provider.setResponses([
      fauxAssistantMessage(fauxToolCall('getTodo', {}), { stopReason: 'toolUse' }),
      fauxAssistantMessage('Recovered answer'),
    ]);
    const input = createTestInput({ deadline: Date.now() - 1 });
    const first = await open(fixture.options);
    const pending = first.execute(input).catch(() => undefined);
    await vi.waitFor(() => expect(fixture.options.client.invoke).toHaveBeenCalledOnce());
    const closing = first.close();
    gate.resolve();
    await closing;
    await pending;
    const second = await open(await fixture.reopen());
    expect(await second.execute(input)).toBe('Recovered answer');
    expect(fixture.options.client.invoke).toHaveBeenCalledTimes(2);
  });

  it('rejects intermediate text when a restricted tool terminates generation', async () => {
    const fixture = await createRuntimeFixture();
    fixture.options.client.tools = [
      {
        name: 'createTodo',
        description: 'Create todo',
        inputSchema: { type: 'object', properties: {} },
      },
    ];
    fixture.provider.setResponses([
      fauxAssistantMessage(
        [{ type: 'text', text: 'Creating them now' }, fauxToolCall('createTodo', {})],
        { stopReason: 'toolUse' },
      ),
    ]);
    const runtime = await open(fixture.options);
    await expect(
      runtime.execute(
        createTestInput({
          report: { type: 'briefing', occurrence: 'today' },
        }),
      ),
    ).rejects.toThrow('no final answer');
    expect(fixture.options.client.invoke).not.toHaveBeenCalled();
  });
});
