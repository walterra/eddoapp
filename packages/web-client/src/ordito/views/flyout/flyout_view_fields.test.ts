/**
 * Tests for the flyout read-only field rendering: the markdown description
 * and the link embed as real content, not a stringified template
 * ("[object Object]"), and empty values fall back to the dash placeholder.
 */
import { clearResourceCache } from '@orditojs/core';
import { render, settle } from '@orditojs/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { todoViewFields } from './flyout_view_fields';

/** Builds a minimal todo fixture. */
function makeTodo(overrides: Partial<Todo> = {}): Todo {
  return {
    _id: 't1',
    _rev: '1-abc',
    active: {},
    blockedBy: [],
    completed: null,
    context: 'private',
    description: '',
    due: '2026-12-28',
    externalId: null,
    link: null,
    metadata: {},
    notes: [],
    parentId: null,
    repeat: null,
    scheduledTime: null,
    scheduledTimeZone: null,
    tags: [],
    title: 'Buy milk',
    version: 'alpha4',
    ...overrides,
  };
}

/** The field-block wrapper under the given field label. */
function blockFor(container: Element, label: string): Element {
  const fields = container.querySelector('[data-testid="flyout-view-fields"]') ?? container;
  for (const block of fields.children) {
    if ((block.firstElementChild?.textContent ?? '').startsWith(label)) return block;
  }
  throw new Error(`no field block labeled "${label}"`);
}

beforeEach(() => {
  clearResourceCache();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify([]), { status: 200 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('flyout view fields', () => {
  it('renders the description as markdown text, not a stringified template', async () => {
    const view = render(() => todoViewFields(makeTodo({ description: 'Shop for **oat milk**' })));
    await settle();
    const block = blockFor(view.container, 'Description');
    expect(block.textContent).toContain('oat milk');
    expect(view.container.textContent).not.toContain('[object Object]');
  });

  it('renders the empty description as the dash placeholder', async () => {
    const view = render(() => todoViewFields(makeTodo()));
    await settle();
    expect(blockFor(view.container, 'Description').textContent).toContain('—');
    expect(view.container.textContent).not.toContain('[object Object]');
  });

  it('renders the link as an anchor, not a stringified template', async () => {
    const view = render(() => todoViewFields(makeTodo({ link: 'https://example.com/x' })));
    await settle();
    const block = blockFor(view.container, 'Link');
    const anchor = block.querySelector('a');
    expect(anchor?.getAttribute('href')).toBe('https://example.com/x');
    expect(anchor?.textContent).toBe('https://example.com/x');
    expect(view.container.textContent).not.toContain('[object Object]');
  });

  it('renders the empty link as the dash placeholder', async () => {
    const view = render(() => todoViewFields(makeTodo()));
    await settle();
    expect(blockFor(view.container, 'Link').textContent).toContain('—');
  });
});
