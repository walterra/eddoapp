import {
  createTestTodoAlpha1,
  createTestTodoAlpha2,
  createTestTodoAlpha3,
  createTestTodoAlpha4,
} from '@eddo/core-shared/api/test-utils';
import { isLatestVersion, migrateTodo } from '@eddo/core-shared/versions/migrate';
import { type TodoAlpha1 } from '@eddo/core-shared/versions/todo_alpha1';
import { type TodoAlpha2 } from '@eddo/core-shared/versions/todo_alpha2';
import { type TodoAlpha3 } from '@eddo/core-shared/versions/todo_alpha3';
import { describe, expect, it } from 'vitest';

describe('Database Migration Functions', () => {
  describe('migrateTodo', () => {
    it('should migrate from alpha1 to alpha4', () => {
      const alpha1Todo: TodoAlpha1 = {
        ...createTestTodoAlpha1({
          _id: '2025-01-01T00:00:00.000Z',
          title: 'Test Todo',
          completed: false,
          context: 'work',
        }),
        _rev: '1-abc',
      };

      const result = migrateTodo(alpha1Todo);

      expect(result.version).toBe('alpha4');
      expect(result.title).toBe('Test Todo');
      expect(result.description).toBe(''); // Alpha1 has no description
      expect(result.active).toEqual({});
      expect(result.externalId).toBe(null);
      expect(result.link).toBe(null);
      expect(result.due).toBe('2025-01-01');
      expect(result.context).toBe('work');
      expect(result.tags).toEqual([]); // Alpha1 has no tags
      expect(result.completed).toBe(null); // false -> null
    });

    it('should migrate from alpha2 to alpha4', () => {
      const alpha2Todo: TodoAlpha2 = {
        ...createTestTodoAlpha2({
          _id: '2025-01-01T00:00:00.000Z',
          title: 'Test Todo',
          description: 'Test description',
          tags: ['test'],
          active: { '2025-01-01': 'start' },
        }),
        _rev: '2-def',
      };

      const result = migrateTodo(alpha2Todo);

      expect(result.version).toBe('alpha4');
      expect(result.active).toEqual({ '2025-01-01': 'start' });
      expect(result.externalId).toBe(null);
      expect(result.link).toBe(null);
    });

    it('should migrate alpha3 todo to alpha4', () => {
      const alpha3Todo = {
        ...createTestTodoAlpha3({
          _id: '2025-01-01T00:00:00.000Z',
          title: 'Test Todo',
          description: 'Test description',
          due: '2025-01-02',
          context: 'work',
          tags: ['test'],
          active: { '2025-01-01': 'start' },
          link: 'https://example.com',
        }),
        _rev: '1-abc',
      } as TodoAlpha3;

      const result = migrateTodo(alpha3Todo);

      expect(result).toEqual({
        ...alpha3Todo,
        scheduledTime: null,
        scheduledTimeZone: null,
        version: 'alpha4',
      });
    });

    it('should normalize timestamp due values during alpha3 migration', () => {
      const alpha3Todo = {
        ...createTestTodoAlpha3({
          _id: '2025-01-01T00:00:00.000Z',
          title: 'Test Todo',
          due: '2025-01-02T23:59:59.999Z',
          context: 'work',
        }),
        _rev: '1-abc',
      } as TodoAlpha3;

      const result = migrateTodo(alpha3Todo);

      expect(result.due).toBe('2025-01-02');
    });

    it('should extract title prefix times during alpha3 migration', () => {
      const alpha3Todo = {
        ...createTestTodoAlpha3({
          _id: '2025-01-01T00:00:00.000Z',
          title: '9:05 Kaiserwinkl Oldtimertage',
          due: '2025-01-02T23:59:59.999Z',
          context: 'work',
        }),
        _rev: '1-abc',
      } as TodoAlpha3;

      const result = migrateTodo(alpha3Todo);

      expect(result.title).toBe('Kaiserwinkl Oldtimertage');
      expect(result.scheduledTime).toBe('09:05');
      expect(result.scheduledTimeZone).toBe(null);
    });

    it('should not extract title prefix times without remaining text', () => {
      const alpha3Todo = {
        ...createTestTodoAlpha3({
          _id: '2025-01-01T00:00:00.000Z',
          title: `0:00 ${' '.repeat(1000)}`,
          due: '2025-01-02T23:59:59.999Z',
          context: 'work',
        }),
        _rev: '1-abc',
      } as TodoAlpha3;

      const result = migrateTodo(alpha3Todo);

      expect(result.title).toBe(alpha3Todo.title);
      expect(result.scheduledTime).toBe(null);
    });

    it('should not extract non-prefix title times during alpha3 migration', () => {
      const alpha3Todo = {
        ...createTestTodoAlpha3({
          _id: '2025-01-01T00:00:00.000Z',
          title: 'Call Alice about 12:30 train',
          due: '2025-01-02T23:59:59.999Z',
          context: 'work',
        }),
        _rev: '1-abc',
      } as TodoAlpha3;

      const result = migrateTodo(alpha3Todo);

      expect(result.title).toBe('Call Alice about 12:30 train');
      expect(result.scheduledTime).toBe(null);
    });

    it('should preserve metadata field when present on alpha3 todo', () => {
      const alpha3TodoWithMetadata = {
        ...createTestTodoAlpha3({
          _id: '2025-01-01T00:00:00.000Z',
          title: 'Agent Task',
          context: 'work',
          metadata: {
            'agent:worktree': '/path/to/.trees/feature-x',
            'agent:branch': 'feature/metadata',
            'github:labels': 'enhancement,priority',
          },
        }),
        _rev: '1-abc',
      } as TodoAlpha3;

      const result = migrateTodo(alpha3TodoWithMetadata);

      expect(result.metadata).toEqual({
        'agent:worktree': '/path/to/.trees/feature-x',
        'agent:branch': 'feature/metadata',
        'github:labels': 'enhancement,priority',
      });
    });

    it('should handle alpha3 todo without metadata field', () => {
      const alpha3TodoWithoutMetadata = {
        ...createTestTodoAlpha3({
          _id: '2025-01-01T00:00:00.000Z',
          title: 'Regular Task',
          context: 'work',
        }),
        _rev: '1-abc',
      } as TodoAlpha3;

      const result = migrateTodo(alpha3TodoWithoutMetadata);

      expect(result.metadata).toBeUndefined();
    });

    it('should throw error for invalid todo', () => {
      const invalidTodo = { invalid: 'data' };

      expect(() => migrateTodo(invalidTodo)).toThrow();
    });
  });

  describe('isLatestVersion', () => {
    it('should return true for alpha4 todo', () => {
      const alpha4Todo = createTestTodoAlpha4({
        _id: '2025-01-01T00:00:00.000Z',
        title: 'Test Todo',
        description: 'Test description',
        due: '2025-01-02',
        context: 'work',
        tags: ['test'],
      });

      expect(isLatestVersion(alpha4Todo)).toBe(true);
    });

    it('should return false for alpha2 todo', () => {
      const alpha2Todo = createTestTodoAlpha2({
        _id: '2025-01-01T00:00:00.000Z',
        title: 'Test Todo',
        description: 'Test description',
        due: '2025-01-02',
        context: 'work',
        tags: ['test'],
      });

      expect(isLatestVersion(alpha2Todo)).toBe(false);
    });

    it('should return false for invalid data', () => {
      expect(isLatestVersion(null)).toBe(false);
      expect(isLatestVersion(undefined)).toBe(false);
      expect(isLatestVersion({})).toBe(false);
      expect(isLatestVersion('string')).toBe(false);
    });
  });
});
