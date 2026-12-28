/**
 * Pure grouping logic for the ordito board view.
 *
 * Mirrors the React board's column pipeline: filter todos (children and
 * filter criteria dropped), group by GTD context into columns, then by due
 * date inside each column, with cards sorted by title. No ordito or DOM
 * imports so it stays unit-testable in isolation.
 */

import { type Todo } from '@eddo/core-shared';

import { CONTEXT_DEFAULT } from '../../../constants';

/** Completion filter shared by the board header and grouping logic. */
export type CompletionStatus = 'all' | 'completed' | 'incomplete';

/** Date-only (YYYY-MM-DD) query range for the board. */
export interface DateRange {
  /** Inclusive first day. */
  start: string;
  /** Inclusive last day. */
  end: string;
}

/** Board filter criteria applied before grouping. */
export interface BoardFilter {
  /** Contexts to keep; empty keeps every context. */
  readonly contexts: readonly string[];
  /** Tags to keep; empty keeps every tag combination. */
  readonly tags: readonly string[];
  /** Completion status filter. */
  readonly status: CompletionStatus;
}

/** Todos sharing one context column and one due date. */
export interface BoardDateGroup {
  /** Due date (YYYY-MM-DD). */
  date: string;
  /** Todos due that date, sorted by title. */
  todos: Todo[];
}

/** One context column: date groups sorted by date. */
export interface BoardColumn {
  /** GTD context name. */
  context: string;
  /** Date groups inside the column. */
  groups: BoardDateGroup[];
}

/** Formats a date as a local YYYY-MM-DD string. */
function toDateString(date: Date): string {
  const year = date.getFullYear().toString().padStart(4, '0');
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const day = date.getDate().toString().padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Shifts a date-only string by whole days using UTC arithmetic. */
function shiftDateString(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

/** Returns the Monday-based week containing the reference date. */
export function weekRange(reference: Date): DateRange {
  const daysSinceMonday = (reference.getDay() + 6) % 7;
  const monday = new Date(reference);
  monday.setDate(reference.getDate() - daysSinceMonday);
  const start = toDateString(monday);
  return { start, end: shiftDateString(start, 6) };
}

/** Shifts a range by whole weeks (negative values move backwards). */
export function shiftRange(range: DateRange, weeks: number): DateRange {
  const days = weeks * 7;
  return { start: shiftDateString(range.start, days), end: shiftDateString(range.end, days) };
}

/** Checks whether a todo's context passes the filter. */
function passesContext(todo: Todo, contexts: readonly string[]): boolean {
  if (contexts.length === 0) return true;
  return contexts.includes(todo.context || CONTEXT_DEFAULT);
}

/** Checks whether a todo's completion status passes the filter. */
function passesStatus(todo: Todo, status: CompletionStatus): boolean {
  if (status === 'completed') return todo.completed !== null;
  if (status === 'incomplete') return todo.completed === null;
  return true;
}

/** Checks whether a todo carries at least one selected tag. */
function passesTags(todo: Todo, tags: readonly string[]): boolean {
  if (tags.length === 0) return true;
  return tags.some((tag) => todo.tags.includes(tag));
}

/** Filters todos for board display: children dropped, criteria applied. */
export function filterBoardTodos(todos: readonly Todo[], filter: BoardFilter): Todo[] {
  return todos.filter(
    (todo) =>
      !todo.parentId &&
      passesContext(todo, filter.contexts) &&
      passesStatus(todo, filter.status) &&
      passesTags(todo, filter.tags),
  );
}

/** Groups todos by the date-only portion of their due date, sorted by title. */
function groupByDate(todos: readonly Todo[]): BoardDateGroup[] {
  const byDate = new Map<string, Todo[]>();
  for (const todo of todos) {
    const date = todo.due.slice(0, 10);
    const existing = byDate.get(date) ?? [];
    existing.push(todo);
    byDate.set(date, existing);
  }
  return Array.from(byDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, dateTodos]) => ({
      date,
      todos: [...dateTodos].sort((a, b) => a.title.localeCompare(b.title)),
    }));
}

/**
 * Groups todos into context columns with due-date groups.
 *
 * @param todos todos from the current date-range resource
 * @param filter context, tag and completion criteria
 * @return columns sorted by context; groups sorted by date; todos by title
 */
export function buildBoardColumns(todos: readonly Todo[], filter: BoardFilter): BoardColumn[] {
  const byContext = new Map<string, Todo[]>();
  for (const todo of filterBoardTodos(todos, filter)) {
    const context = todo.context || CONTEXT_DEFAULT;
    const existing = byContext.get(context) ?? [];
    existing.push(todo);
    byContext.set(context, existing);
  }
  return Array.from(byContext.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([context, contextTodos]) => ({ context, groups: groupByDate(contextTodos) }));
}
