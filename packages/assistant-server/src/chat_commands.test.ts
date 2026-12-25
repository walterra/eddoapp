import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { describe, expect, it, vi } from 'vitest';
import { chatCommandAnswer, parseChatCommand } from './chat_commands.js';
import { generateAnswer, type RequestRuntime } from './request_generation.js';
import type { RuntimeRequestInput } from './state.js';

describe('web chat commands', () => {
  it('recognizes only complete supported commands', () => {
    expect(parseChatCommand(' /new\n')).toBe('new');
    expect(parseChatCommand('/new task')).toBeUndefined();
    expect(parseChatCommand('Explain /new')).toBeUndefined();
    expect(parseChatCommand('/help')).toBeUndefined();
    expect(chatCommandAnswer('new')).toBe('Started a new conversation.');
  });

  it('acknowledges /new without submitting any model input', async () => {
    const conversation = vi.fn();
    const runtime = { conversation } as unknown as RequestRuntime;
    const input: RuntimeRequestInput = {
      account: { username: 'alice' },
      source: { channel: 'web' },
      requestId: 'web:alice:new',
      conversationId: 'fresh',
      text: '/new',
      createdAt: new Date().toISOString(),
      deadline: Date.now() - 1,
    };
    expect(await generateAnswer(input, runtime, BACKGROUND_CONTEXT)).toEqual({
      answer: 'Started a new conversation.',
    });
    expect(conversation).not.toHaveBeenCalled();
  });
});
