import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env';
import { createAssistantConversationDatabase } from './assistant-conversation-database';

const storage = vi.hoisted(() => new Map<string, Record<string, unknown>>());
vi.mock('nano', () => ({
  default: () => ({
    db: {
      use: () => ({
        get: async (id: string) => {
          const doc = storage.get(id);
          if (!doc) throw Object.assign(new Error('missing'), { statusCode: 404 });
          return { ...doc };
        },
        insert: async (doc: Record<string, unknown>) => {
          storage.set(String(doc._id), { ...doc, _rev: '1-test' });
          return { rev: '1-test' };
        },
      }),
    },
  }),
}));

describe('new conversation command identity', () => {
  it('reuses a command conversation without reopening it after another /new', async () => {
    storage.clear();
    const env = { COUCHDB_DB_NAME: 'eddo' } as Env;
    const database = createAssistantConversationDatabase('http://localhost:5984', env, 'alice');
    const first = await database.startNewConversation('assistant_conversation_web_first');
    const duplicate = await database.startNewConversation('assistant_conversation_web_first');
    expect(duplicate._id).toBe(first._id);
    expect(storage.size).toBe(2);
    const second = await database.startNewConversation('assistant_conversation_web_second');
    await database.startNewConversation('assistant_conversation_web_first');
    expect((await database.getOrCreateActive())._id).toBe(second._id);
    expect(storage.get(first._id)?.active).toBe(false);
  });
});
