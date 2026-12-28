/**
 * Tests for the new-todo form schema, boundary parser and body builder.
 */
import { createForm } from '@orditojs/core';
import { describe, expect, it } from 'vitest';

import { formatDateInTimeZone, getSystemTimeZone } from '@eddo/core-shared';

import {
  createTodoBody,
  DUE_FORMAT_MESSAGE,
  parseTodoForm,
  REPEAT_FORMAT_MESSAGE,
  todoFormSchema,
  type TodoFormValues,
} from './todo_form_schema';

function parsePaths(value: TodoFormValues): string[] {
  const result = todoFormSchema.parse(value);
  return result.ok ? [] : result.issues.map((issue) => issue.path.join('.'));
}

describe('todoFormSchema', () => {
  it('accepts a complete valid value', () => {
    expect(
      todoFormSchema.parse({
        title: 'Buy milk',
        context: 'work',
        due: '2026-12-28',
        repeat: '7',
        tags: ['urgent'],
        description: 'two liters',
      }),
    ).toMatchObject({ ok: true });
  });

  it('reports a missing title at path title', () => {
    expect(parsePaths({ title: '', tags: [] })).toContain('title');
    expect(parsePaths({ tags: [] })).toContain('title');
  });

  it('reports a malformed due date at path due', () => {
    expect(parsePaths({ title: 'x', due: '28-12-2026', tags: [] })).toContain('due');
    expect(parsePaths({ title: 'x', due: '2026-12-28', tags: [] })).not.toContain('due');
  });

  it('reports a non-numeric repeat interval at path repeat', () => {
    const issues = todoFormSchema.parse({ title: 'x', repeat: 'weekly', tags: [] });
    expect(issues.ok).toBe(false);
    if (!issues.ok) {
      expect(issues.issues.map((issue) => issue.path.join('.'))).toContain('repeat');
      expect(issues.issues.map((issue) => issue.message)).toContain(REPEAT_FORMAT_MESSAGE);
    }
  });

  it('reports empty tag entries at their index path', () => {
    expect(parsePaths({ title: 'x', tags: ['urgent', ''] })).toContain('tags.1');
  });

  it('reports the due format message', () => {
    const issues = todoFormSchema.parse({ title: 'x', due: 'nope', tags: [] });
    expect(issues.ok).toBe(false);
    if (!issues.ok) {
      expect(issues.issues.map((issue) => issue.message)).toContain(DUE_FORMAT_MESSAGE);
    }
  });
});

describe('createForm tags array field', () => {
  /** Fresh form over the shared schema with the boundary parser wired. */
  function makeForm() {
    return createForm(todoFormSchema, { url: '/api/todos', method: 'POST', parse: parseTodoForm });
  }

  it('builds the optional array as a real array field with addItem/removeAt', () => {
    const form = makeForm();
    const tags = form.fields.tags!;

    expect(typeof tags.addItem).toBe('function');
    expect(typeof tags.removeAt).toBe('function');
    expect(tags.items()).toEqual([]);

    tags.addItem('urgent');
    expect(tags.items()).toHaveLength(1);
    tags.removeAt(0);
    expect(tags.items()).toEqual([]);
  });

  it('validates a form whose tags array is empty', async () => {
    const form = makeForm();
    form.fields.title!.value.set('Buy milk');

    expect(await form.validateAll()).toBe(true);
  });

  it('keeps item rules on array items', async () => {
    const form = makeForm();
    form.fields.title!.value.set('Buy milk');
    form.fields.tags!.addItem('');

    expect(await form.validateAll()).toBe(false);
    expect(form.fields.tags!.error()).toBeDefined();
  });
});

describe('parseTodoForm', () => {
  it('fills defaults for context and due', () => {
    const result = parseTodoForm({ title: 'Buy milk', tags: [] });
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(result.value.context).toBe('private');
    expect(result.value.due).toBe(formatDateInTimeZone(new Date(), getSystemTimeZone()));
    expect(result.value.description).toBe('');
    expect(result.value.repeat).toBeUndefined();
  });

  it('trims title, context and tags, and deduplicates tags', () => {
    const result = parseTodoForm({
      title: '  Buy milk ',
      context: ' work ',
      tags: ['urgent', ' urgent ', 'home'],
    });
    if (!result.ok) throw new Error('expected ok');
    expect(result.value.title).toBe('Buy milk');
    expect(result.value.context).toBe('work');
    expect(result.value.tags).toEqual(['urgent', 'home']);
  });

  it('keys errors by path', () => {
    const result = parseTodoForm({ title: '  ', due: '28-12-2026', repeat: 'abc', tags: [''] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(['due', 'repeat', 'tags.0', 'title']);
  });

  it('rejects repeat intervals below one', () => {
    const result = parseTodoForm({ title: 'x', repeat: '0', tags: [] });
    expect(result.ok).toBe(false);
  });

  it('rejects non-object payloads', () => {
    const result = parseTodoForm('nope');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.title).toBeDefined();
  });

  it('accepts untouched form values through the boundary', () => {
    const result = parseTodoForm({ tags: [] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.title).toBeDefined();
  });
});

describe('createTodoBody', () => {
  function normalized() {
    const result = parseTodoForm({
      title: 'Buy milk',
      context: 'work',
      due: '2026-12-28',
      repeat: '7',
      tags: ['urgent'],
      description: 'two liters',
    });
    if (!result.ok) throw new Error('expected ok');
    return result.value;
  }

  it('builds the closed alpha4 body without identity fields', () => {
    const body = createTodoBody(normalized(), 'Europe/Berlin');
    expect(body).toEqual({
      active: {},
      completed: null,
      context: 'work',
      description: 'two liters',
      due: '2026-12-28',
      link: null,
      parentId: null,
      repeat: 7,
      scheduledTime: null,
      scheduledTimeZone: null,
      tags: ['urgent'],
      title: 'Buy milk',
      version: 'alpha4',
    });
  });

  it('maps an absent repeat interval to null', () => {
    const result = parseTodoForm({ title: 'x', tags: [] });
    if (!result.ok) throw new Error('expected ok');
    expect(createTodoBody(result.value).repeat).toBeNull();
  });

  it('extracts a scheduled time from an HH:mm title prefix', () => {
    const result = parseTodoForm({ title: '9:30 Standup', tags: [] });
    if (!result.ok) throw new Error('expected ok');
    const body = createTodoBody(result.value, 'Europe/Berlin');
    expect(body.title).toBe('Standup');
    expect(body.scheduledTime).toBe('09:30');
    expect(body.scheduledTimeZone).toBe('Europe/Berlin');
  });

  it('carries a trimmed link and parentId into the body', () => {
    const result = parseTodoForm({
      title: 'x',
      link: ' https://ex.dev ',
      parentId: ' p1 ',
      tags: [],
    });
    if (!result.ok) throw new Error('expected ok');
    const body = createTodoBody(result.value);
    expect(body.link).toBe('https://ex.dev');
    expect(body.parentId).toBe('p1');
  });

  it('nulls empty link and parentId', () => {
    const result = parseTodoForm({ title: 'x', link: '  ', parentId: ' ', tags: [] });
    if (!result.ok) throw new Error('expected ok');
    const body = createTodoBody(result.value);
    expect(body.link).toBeNull();
    expect(body.parentId).toBeNull();
  });
});

describe('parseTodoForm options', () => {
  it('honors an explicit timezone for the due default', () => {
    const result = parseTodoForm({ title: 'x', tags: [] }, { timeZone: 'Europe/Berlin' });
    if (!result.ok) throw new Error('expected ok');
    expect(result.value.due).toBe(formatDateInTimeZone(new Date(), 'Europe/Berlin'));
  });

  it('seeds the context default from a fixed parent', () => {
    const result = parseTodoForm(
      { title: 'x', tags: [] },
      { parentTodo: { _id: 'p1', context: 'work' } },
    );
    if (!result.ok) throw new Error('expected ok');
    expect(result.value.context).toBe('work');
    expect(result.value.parentId).toBe('p1');
  });

  it('keeps an explicit context over the fixed parent context', () => {
    const result = parseTodoForm(
      { title: 'x', context: 'home', tags: [] },
      { parentTodo: { _id: 'p1', context: 'work' } },
    );
    if (!result.ok) throw new Error('expected ok');
    expect(result.value.context).toBe('home');
  });

  it('lets a fixed parent win over the parentId input', () => {
    const result = parseTodoForm(
      { title: 'x', parentId: 'other', tags: [] },
      { parentTodo: { _id: 'p1' } },
    );
    if (!result.ok) throw new Error('expected ok');
    expect(result.value.parentId).toBe('p1');
  });
});
