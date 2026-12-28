/**
 * Tests for the chat message height estimator and virtual-options merge.
 */
import { describe, expect, it } from 'vitest';

import type { ChatMessage } from '@orditojs/ui-components';

import { estimateChatMessage, virtualListOptions } from './message_estimate';

function textMessage(content: string): ChatMessage {
  return { id: 'm1', role: 'assistant', content };
}

describe('estimateChatMessage', () => {
  it('returns a positive estimate that grows with content', () => {
    const short = estimateChatMessage(textMessage('hi'));
    const long = estimateChatMessage(textMessage('x'.repeat(300)));
    expect(short).toBeGreaterThan(0);
    expect(long).toBeGreaterThan(short);
  });

  it('adds budgets for image and tool parts', () => {
    const withImage = estimateChatMessage({
      id: 'm1',
      role: 'assistant',
      content: 'look',
      parts: [{ kind: 'image', src: 'data:image/png;base64,QUJD' }],
    });
    const withTool = estimateChatMessage({
      id: 'm2',
      role: 'assistant',
      content: 'run',
      parts: [{ kind: 'tool', call: { name: 'bash' } }],
    });
    expect(withImage).toBeGreaterThan(estimateChatMessage(textMessage('look')));
    expect(withTool).toBeGreaterThan(estimateChatMessage(textMessage('run')));
  });

  it('estimates parts-bearing messages from their parts', () => {
    const parts = estimateChatMessage({
      id: 'm1',
      role: 'assistant',
      content: '',
      parts: [{ kind: 'text', text: 'x'.repeat(120) }],
    });
    expect(parts).toBeGreaterThan(estimateChatMessage(textMessage('')));
  });
});

describe('virtualListOptions', () => {
  it('returns undefined without overrides', () => {
    expect(virtualListOptions()).toBeUndefined();
    expect(virtualListOptions(undefined)).toBeUndefined();
  });

  it('fills the default estimator and keeps overrides', () => {
    const measure = (): number => 42;
    const options = virtualListOptions({ overscan: 5, measure });
    expect(options?.estimateSize?.(textMessage('hi'))).toBeGreaterThan(0);
    expect(options?.overscan).toBe(5);
    expect(options?.measure?.(textMessage('hi'))).toBe(42);
  });

  it('honors a custom estimateSize', () => {
    const options = virtualListOptions({ estimateSize: () => 7 });
    expect(options?.estimateSize?.(textMessage('hi'))).toBe(7);
  });
});
