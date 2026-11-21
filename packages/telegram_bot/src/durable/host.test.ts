import type { Bot } from 'grammy';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BotContext } from '../bot/bot.js';
import { logger } from '../utils/logger.js';

const fixture = vi.hoisted(() => ({
  open: vi.fn(),
  close: vi.fn(),
  execute: vi.fn(),
  enqueue: vi.fn(),
  authorize: vi.fn(),
  getOrCreateActive: vi.fn(),
  provision: vi.fn(),
  users: vi.fn(),
  selection: vi.fn(),
  status: vi.fn(),
}));
vi.mock('@eddo/core-server', () => ({
  createEnv: () => ({ COUCHDB_URL: 'http://unused' }),
  normalizeTimeZone: () => 'UTC',
  formatDateInTimeZone: (date: Date) => date.toISOString().slice(0, 10),
  createUserRegistry: () => ({
    list: fixture.users,
    findByUsername: async (username: string) => ({
      username,
      telegram_id: username === 'unlinked' ? undefined : username === 'bob' ? 456 : 123,
      status: 'active',
      preferences: { mcpApiKey: 'secret' },
    }),
  }),
  createAssistantConversationDatabase: () => ({
    ensureDatabase: async () => {},
    setupDesignDocuments: async () => {},
    getOrCreateActive: fixture.getOrCreateActive,
  }),
}));
vi.mock('pi-durable-couchdb', () => ({ openCouchDbStorage: async () => ({ close: vi.fn() }) }));
vi.mock('@earendil-works/pi-ai/providers/all', () => ({
  builtinModels: () => ({ getModel: () => true, getAuth: async () => true }),
}));
vi.mock('../mcp/client.js', () => ({
  getMCPClient: () => ({ tools: [] }),
  scopeMCPIntegration: async () => ({ tools: [] }),
}));
vi.mock('../utils/config.js', () => ({
  appConfig: { BOT_PERSONA_ID: 'gtd_coach', LLM_MODEL: 'anthropic/configured-model' },
}));
vi.mock('../ai/llm-model-resolution.js', () => ({ resolveConfiguredModel: fixture.selection }));
vi.mock('../utils/logger.js', () => ({ logger: { error: vi.fn() } }));
vi.mock('./couch.js', () => ({ provisionDurableDatabase: fixture.provision }));
vi.mock('./projection.js', () => ({ projectDurableExchange: vi.fn() }));
vi.mock('./assistant_runtime.js', () => ({ openAssistantRuntime: fixture.open }));
vi.mock('./tools.js', () => ({
  resolveDurableUser: fixture.authorize,
  authorizeDurableRequest: fixture.authorize,
}));

import {
  admitWebAssistantMessage,
  enqueueDurableReport,
  executeDurableMessage,
  getWebAssistantRequestStatus,
  startDurableHost,
  stopDurableHost,
} from './host.js';

let finish: () => void;
const bot = { botInfo: { id: 77 }, api: { sendMessage: vi.fn() } } as unknown as Bot<BotContext>;

function context(): BotContext {
  return {
    session: { user: { username: 'alice' } },
    from: { id: 123 },
    chat: { id: 123, type: 'private' },
    message: { message_id: 4, date: 1_000_000 },
    update: { update_id: 19 },
  } as unknown as BotContext;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  fixture.users.mockResolvedValue([
    { username: 'alice', status: 'active', telegram_id: 123, preferences: { mcpApiKey: 'secret' } },
  ]);
  fixture.selection.mockReturnValue({ provider: 'anthropic', modelId: 'configured-model' });
  fixture.getOrCreateActive.mockResolvedValue({ _id: 'active_chat' });
  fixture.provision.mockResolvedValue({ url: 'http://unused/runtime' });
  fixture.authorize.mockResolvedValue({ username: 'alice' });
  fixture.execute.mockResolvedValue('Done');
  fixture.enqueue.mockResolvedValue(undefined);
  fixture.status.mockImplementation(async (requestId: string) => ({
    requestId,
    conversationId: 'active_chat',
    status: 'queued',
  }));
  const closed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  fixture.close.mockImplementation(async () => {
    finish();
  });
  fixture.open.mockResolvedValue({
    execute: fixture.execute,
    enqueue: fixture.enqueue,
    close: fixture.close,
    closed,
    getRequestStatus: fixture.status,
  });
});
afterEach(async () => {
  await stopDurableHost();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('durable host ownership and supervision', () => {
  it.each([
    ['LLM_MAX_TOKENS', '0'],
    ['LLM_REASONING_EFFORT', 'turbo'],
  ])('rejects invalid %s before opening any user journal', async (name, value) => {
    vi.stubEnv(name, value);
    await expect(startDurableHost(bot)).rejects.toThrow();
    expect(fixture.open).not.toHaveBeenCalled();
  });

  it('logs the nested SDK failure without dumping its payload or credentials', async () => {
    const networkError = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    const cause = new TypeError(
      'fetch failed for https://admin:db-secret@example.com/db?token=query-secret Authorization: Bearer header-secret',
      { cause: networkError },
    );
    fixture.open.mockRejectedValueOnce(
      Object.assign(new Error('Era negotiation failed'), {
        name: 'SdkError',
        code: 'ERA_NEGOTIATION_FAILED',
        data: { cause, privatePayload: 'raw-sdk-payload' },
      }),
    );

    await startDurableHost(bot);

    expect(logger.error).toHaveBeenCalledWith(
      'Durable runtime opening failed; recovery will retry',
      expect.objectContaining({
        username: 'alice',
        error: expect.objectContaining({
          name: 'SdkError',
          code: 'ERA_NEGOTIATION_FAILED',
          message: 'Era negotiation failed',
          cause: expect.objectContaining({
            name: 'TypeError',
            message: expect.stringContaining('fetch failed'),
            stack: expect.stringContaining('host.test.ts:'),
            cause: expect.objectContaining({
              code: 'ECONNREFUSED',
              message: 'connect ECONNREFUSED',
            }),
          }),
        }),
      }),
    );
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toMatch(
      /db-secret|query-secret|header-secret|raw-sdk-payload/,
    );
  });

  it('recovers eligible linked and web-only accounts and uses LLM_MODEL', async () => {
    fixture.users.mockResolvedValue([
      {
        username: 'alice',
        status: 'active',
        telegram_id: 123,
        preferences: { mcpApiKey: 'secret' },
      },
      {
        username: 'bob',
        status: 'active',
        telegram_id: 456,
        preferences: { mcpApiKey: 'other-key' },
      },
      { username: 'unlinked', status: 'active', preferences: { mcpApiKey: 'secret' } },
      {
        username: 'inactive',
        status: 'inactive',
        telegram_id: 456,
        preferences: { mcpApiKey: 'secret' },
      },
      { username: 'missing-key', status: 'active', telegram_id: 456, preferences: {} },
    ]);
    await startDurableHost(bot);
    expect(fixture.open).toHaveBeenCalledTimes(3);
    expect(fixture.open).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'unlinked', telegramId: undefined }),
    );
    expect(fixture.selection).toHaveBeenCalledWith(
      'anthropic/configured-model',
      expect.any(Object),
    );
    expect(fixture.open).toHaveBeenCalledWith(
      expect.objectContaining({ model: { provider: 'anthropic', modelId: 'configured-model' } }),
    );
  });

  it('starts without Telegram and admits web-only accounts into one cached runtime', async () => {
    fixture.users.mockResolvedValue([
      { username: 'unlinked', status: 'active', preferences: { mcpApiKey: 'secret' } },
    ]);
    await startDurableHost();
    const input = {
      username: 'unlinked',
      requestId: '70f72756-993e-4cae-8108-f6b723391ae1',
      text: 'Hello',
    };
    await admitWebAssistantMessage(input);
    await getWebAssistantRequestStatus({
      username: 'unlinked',
      requestId: `web:unlinked:${input.requestId}`,
    });
    expect(fixture.open).toHaveBeenCalledOnce();
    expect(fixture.open).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'unlinked', telegramId: undefined }),
    );
    expect(fixture.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ source: { channel: 'web' }, conversationId: 'active_chat' }),
    );
    expect(fixture.execute).not.toHaveBeenCalled();
  });

  it('shares the same cached owner for web and Telegram and rejects duplicate host starts', async () => {
    const opening = startDurableHost(bot);
    await expect(startDurableHost(bot)).rejects.toThrow('already running');
    await opening;
    await admitWebAssistantMessage({
      username: 'alice',
      requestId: '70f72756-993e-4cae-8108-f6b723391ae1',
      text: 'Hello',
    });
    await executeDurableMessage('Follow up', context());
    expect(fixture.open).toHaveBeenCalledOnce();
    await expect(startDurableHost(bot)).rejects.toThrow('already running');
    expect(fixture.open).toHaveBeenCalledOnce();
  });

  it('admits scheduled reports into the same active conversation without awaiting delivery', async () => {
    await startDurableHost(bot);
    await enqueueDurableReport({
      username: 'alice',
      telegramId: 123,
      type: 'briefing',
      occurrence: 'alice:2026-10-20:07:00',
      text: 'Scheduled briefing',
      deadline: Date.now() + 300_000,
    });
    expect(fixture.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'active_chat',
        requestId: 'report:77:briefing:alice:2026-10-20:07:00',
        report: { type: 'briefing', occurrence: 'alice:2026-10-20:07:00' },
      }),
    );
    expect(fixture.execute).not.toHaveBeenCalled();
  });

  it('shares one runtime and uses stable bot/update identities', async () => {
    await startDurableHost(bot);
    expect(await executeDurableMessage('hello', context())).toBe('Done');
    await executeDurableMessage('hello', context());
    expect(fixture.open).toHaveBeenCalledOnce();
    expect(fixture.execute).toHaveBeenLastCalledWith(
      expect.objectContaining({
        requestId: 'telegram:77:19',
        conversationId: 'active_chat',
        telegramId: 123,
        chatId: 123,
      }),
    );
  });

  it('reopens failed sessions without waiting for another Telegram update', async () => {
    await startDurableHost(bot);
    finish();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fixture.open).toHaveBeenCalledTimes(2);
  });

  it('rejects non-private chats before opening or admitting work', async () => {
    await startDurableHost(bot);
    const ctx = context();
    Object.assign(ctx.chat!, { type: 'group' });
    await expect(executeDurableMessage('hello', ctx)).rejects.toThrow('private Telegram chat');
    expect(fixture.execute).not.toHaveBeenCalled();
  });

  it('rechecks authorization at admission instead of trusting cached sessions', async () => {
    await startDurableHost(bot);
    fixture.authorize.mockRejectedValue(new Error('revoked'));
    await expect(executeDurableMessage('hello', context())).rejects.toThrow('revoked');
    expect(fixture.execute).not.toHaveBeenCalled();
  });
});
