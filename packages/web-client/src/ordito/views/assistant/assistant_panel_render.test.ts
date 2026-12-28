/**
 * Tests for the assistant panel parts projection (ordito #115) and the
 * message render hook: entries project onto kit messages carrying the
 * parts model, and rendering consumes the message's parts alone.
 */
import { effectScope } from '@orditojs/core';
import { describe, expect, it } from 'vitest';

import type { PanelEntry } from './assistant_entries';
import { renderMessage, toChatMessage } from './assistant_panel_render';

/** Builds an assistant entry with optional thinking/images. */
function assistantEntry(
  patch: Partial<Extract<PanelEntry, { kind: 'assistant' }>> = {},
): Extract<PanelEntry, { kind: 'assistant' }> {
  return { kind: 'assistant', id: 'a1', content: 'answer', ...patch };
}

describe('toChatMessage', () => {
  it('projects a plain user entry without parts', () => {
    expect(toChatMessage({ kind: 'user', id: 'u1', content: 'hello' })).toEqual({
      id: 'u1',
      role: 'user',
      content: 'hello',
    });
  });

  it('projects user images as image parts followed by the text part', () => {
    const message = toChatMessage({
      kind: 'user',
      id: 'u1',
      content: 'look at this',
      images: ['data:image/png;base64,QUJD'],
    });
    expect(message.parts).toEqual([
      { kind: 'image', src: 'data:image/png;base64,QUJD', alt: 'Attached image' },
      { kind: 'text', text: 'look at this' },
    ]);
  });

  it('projects assistant thinking and text in render order', () => {
    const message = toChatMessage(assistantEntry({ thinking: 'pondering', content: 'the answer' }));
    expect(message.parts).toEqual([
      { kind: 'thinking', text: 'pondering' },
      { kind: 'text', text: 'the answer' },
    ]);
  });

  it('projects a running tool entry with an undefined result payload', () => {
    const message = toChatMessage({
      kind: 'tool',
      id: 'tool:call-1',
      name: 'bash',
      args: { type: 'toolCall', name: 'bash' },
      result: undefined,
      status: 'running',
    });
    expect(message.parts).toEqual([
      {
        kind: 'tool',
        call: { name: 'bash', args: { type: 'toolCall', name: 'bash' } },
        result: undefined,
      },
    ]);
  });

  it('projects resolved tool entries with the result payload', () => {
    const done = toChatMessage({
      kind: 'tool',
      id: 'tool:call-1',
      name: 'bash',
      args: {},
      result: 'file.txt',
      status: 'done',
    });
    const errored = toChatMessage({
      kind: 'tool',
      id: 'tool:call-2',
      name: 'bash',
      args: {},
      result: 'nope',
      status: 'errored',
    });
    expect(done.parts?.[0]).toMatchObject({ result: { text: 'file.txt', isError: false } });
    expect(errored.parts?.[0]).toMatchObject({ result: { text: 'nope', isError: true } });
  });
});

describe('renderMessage', () => {
  it('renders plain user content as the content string', () => {
    const produced = renderMessage({ id: 'u1', role: 'user', content: 'hello' });
    expect(typeof produced).toBe('string');
    expect(produced).toBe('hello');
  });

  it('renders assistant markdown from a text part', () => {
    const scope = effectScope();
    scope.run(() => {
      const produced = renderMessage({
        id: 'a1',
        role: 'assistant',
        content: '',
        parts: [{ kind: 'text', text: '**bold**' }],
      });
      const template = produced as { fragment: DocumentFragment };
      expect(template.fragment.querySelector('strong')?.textContent).toBe('bold');
    });
    scope.dispose();
  });

  it('renders user images with plain text next to them', () => {
    const scope = effectScope();
    scope.run(() => {
      const produced = renderMessage({
        id: 'u1',
        role: 'user',
        content: 'look',
        parts: [
          { kind: 'image', src: 'data:image/png;base64,QUJD', alt: 'Attached image' },
          { kind: 'text', text: 'look' },
        ],
      }) as { fragment: DocumentFragment };
      const wrapper = produced.fragment.querySelector('.oc-chat__msg--user');
      expect(wrapper?.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,QUJD');
      expect(wrapper?.querySelector('.oc-assistant__user-text')?.textContent).toBe('look');
      expect(wrapper?.getAttribute('data-message-id')).toBe('u1');
    });
    scope.dispose();
  });

  it('renders a tool part as a tool card with its status', () => {
    const scope = effectScope();
    scope.run(() => {
      const produced = renderMessage({
        id: 'tool:call-1',
        role: 'assistant',
        content: '',
        parts: [
          {
            kind: 'tool',
            call: { name: 'bash', args: { command: 'ls' } },
            result: { text: 'file.txt', isError: false },
          },
        ],
      }) as { fragment: DocumentFragment };
      expect(produced.fragment.querySelector('.oc-tool__name')?.textContent).toBe('bash');
      expect(produced.fragment.querySelector('.oc-tool__badge')?.textContent).toBe('Done');
    });
    scope.dispose();
  });
});
