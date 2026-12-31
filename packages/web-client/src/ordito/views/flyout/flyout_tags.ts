/**
 * Tags chips field for the ordito flyout editor.
 *
 * Same interaction as the add-todo form's tags field (todo_form/tag_entry.ts
 * — chips with remove, Enter-to-add, capped suggestion list with arrow
 * navigation, Backspace removes the last chip), typed generically over the
 * flyout form's tags array field instead of the add-form's.
 */

import {
  computed,
  html,
  signal,
  type ArrayFieldApi,
  type Computed,
  type FormApi,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';

import { button } from '@orditojs/ui-components';

import { tagsResource } from '../../todo_resources';
import {
  filterTagSuggestions,
  moveSuggestionIndex,
  resolveEnterTag,
} from '../todo_form/tag_suggestions';
import type { FlyoutFormValues } from './flyout_form_schema';

/** The tags array field API of the flyout form. */
export type TagsFieldApi = NonNullable<FormApi<FlyoutFormValues>['fields']['tags']> &
  ArrayFieldApi<string>;

/** One scalar chip item. */
interface TagItemApi {
  readonly value: () => string | undefined;
}

/** Live tags value list; recomputes on addItem/removeAt. */
function currentTags(tags: TagsFieldApi): Computed<string[]> {
  return computed(() => tags.items().map((item: TagItemApi) => item.value() ?? ''));
}

/** Caller-wired suggestion source and lazy loader for the tags field. */
export interface TagDeps {
  /** Tracked read of the known tags (e.g. from tagsResource). */
  suggestions: () => string[];
  /** Kick a lazy reload of the suggestion source when nothing is cached. */
  ensureSuggestions: () => void;
}

/** One tag chip with its remove button. */
function tagChip(item: TagItemApi, index: number, tags: TagsFieldApi): TemplateResult {
  const value = computed(() => item.value() ?? '');
  return html`<span class="oc-tag"
    >${value}${button({
      children: '×',
      class: 'oc-tag__remove',
      onclick: (): void => tags.removeAt(index),
    })}
  </span>`;
}

/** Chips row; re-renders on structural edits. */
function tagChips(tags: TagsFieldApi): TemplateResult {
  const chips = computed(() => tags.items().map((item, index) => tagChip(item, index, tags)));
  return html`<div class="oc-tag-row">${chips}</div>`;
}

/** Suggestion rows; highlight follows the selected index. */
function suggestionRow(suggestion: string, onPick: (tag: string) => void): TemplateResult {
  return html`<button
    type="button"
    role="option"
    class="oc-tag-suggestion"
    onmousedown=${(event: MouseEvent): void => event.preventDefault()}
    onclick=${(): void => onPick(suggestion)}
  >
    ${suggestion}
  </button>`;
}

/** Editor-local entry state (typed value, highlight, dismissal). */
interface EntryState {
  readonly entry: Signal<string>;
  readonly selected: Signal<number>;
  readonly dismissed: Signal<boolean>;
}

/** Everything the chips field's key handler needs. */
interface ChipContext {
  readonly tags: TagsFieldApi;
  readonly state: EntryState;
  readonly filtered: Computed<string[]>;
  readonly visible: Computed<boolean>;
  readonly existing: () => string[];
}

/** Adds a tag (dedupe) and re-arms the entry. */
function addTag(ctx: ChipContext, tag: string): void {
  const trimmed = tag.trim();
  if (trimmed !== '' && !ctx.existing().includes(trimmed)) ctx.tags.addItem(trimmed);
  ctx.state.entry.set('');
  ctx.state.selected.set(-1);
  ctx.state.dismissed.set(false);
}

/** Arrow-key suggestion navigation. */
function handleArrow(ctx: ChipContext, key: string): boolean {
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return false;
  if (!ctx.visible() || ctx.filtered().length === 0) return true;
  ctx.state.selected.set(moveSuggestionIndex(key, ctx.state.selected(), ctx.filtered().length));
  return true;
}

/** Enter adds the resolved suggestion tag. */
function handleEnter(ctx: ChipContext): boolean {
  const tag = resolveEnterTag(
    ctx.visible(),
    ctx.state.selected(),
    ctx.filtered(),
    ctx.state.entry(),
  );
  if (tag !== '') addTag(ctx, tag);
  return true;
}

/** Backspace on an empty entry removes the last chip. */
function handleBackspace(ctx: ChipContext): boolean {
  if (ctx.state.entry() !== '' || ctx.existing().length === 0) return false;
  ctx.tags.removeAt(ctx.existing().length - 1);
  return true;
}

/** Key dispatch: arrows, Enter, Backspace, Escape. */
function keyHandler(ctx: ChipContext): (event: KeyboardEvent) => void {
  return (event: KeyboardEvent): void => {
    const key = event.key;
    const arrows = key === 'ArrowDown' || key === 'ArrowUp';
    if (arrows && handleArrow(ctx, key)) event.preventDefault();
    else if (key === 'Enter') {
      event.preventDefault();
      handleEnter(ctx);
    } else if (key === 'Backspace' && handleBackspace(ctx)) event.preventDefault();
    else if (key === 'Escape' && ctx.visible()) ctx.state.dismissed.set(true);
  };
}

/** Seeds the form's tags array field from the loaded todo's tags. */
export function seedTags(tags: TagsFieldApi, initial: readonly string[]): void {
  for (const tag of initial) tags.addItem(tag);
}

/** The tags chips field: entry input, chips row, suggestion list. */
export function flyoutTagsField(tags: TagsFieldApi, deps: TagDeps): TemplateResult {
  const state: EntryState = {
    entry: signal<string>(''),
    selected: signal<number>(-1),
    dismissed: signal<boolean>(false),
  };
  const existing = currentTags(tags);
  const filtered = computed(() =>
    filterTagSuggestions(deps.suggestions(), state.entry(), existing()),
  );
  const visible = computed(
    () => !state.dismissed() && state.entry() !== '' && filtered().length > 0,
  );
  const ctx: ChipContext = { tags, state, filtered, visible, existing: () => existing() };
  const hidden = computed(() => (visible() ? undefined : 'true'));
  const rows = computed(() => filtered().map((tag) => suggestionRow(tag, (t) => addTag(ctx, t))));
  const errorText = computed(() => tags.error() ?? '');

  return html`<div class="oc-field">
    <label class="oc-field__label">Tags</label> ${tagChips(tags)}
    <input
      class="oc-field__input"
      aria-label="Add tag"
      placeholder="Add tags..."
      value="${state.entry}"
      onfocus=${(): void => deps.ensureSuggestions()}
      onblur=${(): void => {
        state.dismissed.set(true);
        state.selected.set(-1);
      }}
      oninput=${(): void => {
        state.dismissed.set(false);
        state.selected.set(-1);
      }}
      onkeydown=${keyHandler(ctx)}
    />
    <div class="oc-tag-suggestions" role="listbox" hidden="${hidden}">${rows}</div>
    <span class="oc-field__error" role="alert">${errorText}</span>
  </div>`;
}

/** Suggestion deps fed from the shared tags resource (lazy refresh on focus). */
export function tagSuggestionDeps(): TagDeps {
  const tags = tagsResource();
  return {
    ensureSuggestions: (): void => {
      const state = tags.peek();
      if (state.data === undefined) void tags.refresh();
    },
    suggestions: (): string[] => {
      const data = tags().data;
      return Array.isArray(data) ? data : [];
    },
  };
}
