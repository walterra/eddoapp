/**
 * Tests for the flyout edit-form schema: boundary parsing (normalization
 * and required-field errors) and todo assembly (field mapping and
 * scheduled-time zone semantics).
 */
import { describe, expect, it } from 'vitest';

import type { Todo } from '@eddo/core-shared';

import { assembleEditedTodo, parseFlyoutForm } from './flyout_form_schema';

/** Builds a minimal todo fixture. */
function makeTodo(overrides: Partial<Todo> = {}): Todo {
  return {
    _id: 't1',
    _rev: '1-abc',
    active: {},
    blockedBy: ['b1'],
    completed: null,
    context: 'private',
    description: 'old description',
    due: '2026-12-28',
    externalId: null,
    link: null,
    metadata: {},
    notes: [],
    parentId: null,
    repeat: null,
    scheduledTime: null,
    scheduledTimeZone: null,
    tags: ['gtd:next'],
    title: 'Buy milk',
    version: 'alpha4',
    ...overrides,
  };
}

describe('parseFlyoutForm', () => {
  it('normalizes text fields and keeps booleans', () => {
    const result = parseFlyoutForm({
      completed: true,
      context: ' work ',
      due: '2027-01-01',
      repeat: '3',
      title: 'Ship it',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({
      completed: true,
      context: 'work',
      due: '2027-01-01',
      repeat: '3',
      title: 'Ship it',
    });
  });

  it('rejects a missing title', () => {
    const result = parseFlyoutForm({ due: '2027-01-01' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors['title']).toBeDefined();
  });

  it('rejects a malformed due date', () => {
    const result = parseFlyoutForm({ due: 'tomorrow', title: 'x' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors['due']).toBeDefined();
  });

  it('rejects a non-numeric repeat', () => {
    const result = parseFlyoutForm({ repeat: 'weekly', title: 'x' });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors['repeat']).toBeDefined();
  });

  it('rejects non-object payloads', () => {
    expect(parseFlyoutForm('nope').ok).toBe(false);
  });
});

describe('assembleEditedTodo', () => {
  it('maps every form field onto the todo', () => {
    const edited = assembleEditedTodo(
      makeTodo(),
      {
        completed: true,
        context: 'home',
        description: 'new',
        due: '2027-01-01',
        externalId: 'github:walterra/eddoapp/issues/1',
        link: 'https://example.com',
        parentId: 'p1',
        repeat: '5',
        scheduledTime: '09:30',
        tags: ['a', 'b'],
        title: 'New title',
      },
      'Europe/Berlin',
    );
    expect(edited).toMatchObject({
      completed: expect.any(String),
      context: 'home',
      description: 'new',
      due: '2027-01-01',
      externalId: 'github:walterra/eddoapp/issues/1',
      link: 'https://example.com',
      parentId: 'p1',
      repeat: 5,
      scheduledTime: '09:30',
      scheduledTimeZone: 'Europe/Berlin',
      tags: ['a', 'b'],
      title: 'New title',
    });
  });

  it('keeps untouched fields and clears empties to null', () => {
    const edited = assembleEditedTodo(makeTodo(), { due: '2027-01-01', title: 'Buy milk' });
    expect(edited.blockedBy).toEqual(['b1']);
    expect(edited.completed).toBeNull();
    expect(edited.link).toBeNull();
    expect(edited.repeat).toBeNull();
    expect(edited.scheduledTime).toBeNull();
    expect(edited.description).toBe('');
    expect(edited.tags).toEqual(['gtd:next']);
  });

  it('clearing the scheduled time nulls the zone', () => {
    const edited = assembleEditedTodo(
      makeTodo({ scheduledTime: '10:00', scheduledTimeZone: 'UTC' }),
      { title: 'x' },
      'UTC',
    );
    expect(edited.scheduledTime).toBeNull();
    expect(edited.scheduledTimeZone).toBeNull();
  });
});
