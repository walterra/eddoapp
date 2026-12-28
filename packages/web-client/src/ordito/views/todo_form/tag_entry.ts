/**
 * Tags field for the add-todo form: chips with per-chip remove, an
 * Enter-to-add entry input, and a suggestion list fed by the caller's
 * known-tags source. Mirrors the React TagInput (`src/components/
 * tag_input.tsx`): case-insensitive substring filtering minus existing
 * tags (capped at five), ArrowUp/ArrowDown wraparound navigation, Enter
 * adds the highlighted suggestion or the typed value, Backspace on an
 * empty entry removes the last chip, Escape and blur hide the list.
 */

import {
  computed,
  html,
  signal,
  type Computed,
  type FormApi,
  type Signal,
  type TemplateResult,
} from '@orditojs/core';

import { button, cls, cx } from '@orditojs/ui-components';

import { filterTagSuggestions, moveSuggestionIndex, resolveEnterTag } from './tag_suggestions';
import type { TodoFormValues } from './todo_form_schema';

/** The tags array field API, inferred from the form type. */
type TagsFieldApi = NonNullable<FormApi<TodoFormValues>['fields']['tags']>;

/** Scalar item of the tags array field (the core barrel omits the type). */
interface TagItemApi {
  readonly value: () => string | undefined;
}

/** Caller-wired suggestion source and lazy loader for the tags field. */
export interface TagEntryDeps {
  /** Tracked read of the known tags (e.g. from tagsResource). */
  suggestions: () => string[];
  /** Kick a lazy reload of the suggestion source when nothing is cached. */
  ensureSuggestions: () => void;
}

/** Reactive entry state shared by the input, the key handler and the list. */
interface TagEntryState {
  readonly entryValue: Signal<string>;
  readonly selectedIndex: Signal<number>;
  /** True once Escape or blur dismissed the list; new typing re-arms it. */
  readonly dismissed: Signal<boolean>;
}

/** Everything the key handler needs from the field. */
interface KeyHandlerContext {
  readonly tags: TagsFieldApi;
  readonly state: TagEntryState;
  readonly filtered: Computed<string[]>;
  readonly visible: Computed<boolean>;
  readonly existing: () => string[];
  readonly addTag: (tag: string) => void;
}

/** Current tag values, tracked; recomputes on addItem/removeAt. */
function currentTagValues(tags: TagsFieldApi): Computed<string[]> {
  return computed(() => tags.items().map((item: TagItemApi) => item.value() ?? ''));
}

/** One tag chip: its value plus a remove button. */
function tagChip(item: TagItemApi, index: number, tags: TagsFieldApi): TemplateResult {
  const value = computed(() => item.value() ?? '');
  return html`<span class="oc-tag">
    ${value}
    ${button({ children: '×', class: 'oc-tag__remove', onclick: () => tags.removeAt(index) })}
  </span>`;
}

/** Chips row for the tags field; re-renders on addItem/removeAt. */
function tagChips(tags: TagsFieldApi): TemplateResult {
  const chips = computed(() => tags.items().map((item, index) => tagChip(item, index, tags)));
  return html`<div class="oc-tag-row">${chips}</div>`;
}

/** Suggestion rows: highlight follows the selected index. */
function suggestionRow(
  suggestion: string,
  index: number,
  state: TagEntryState,
  onPick: (tag: string) => void,
): TemplateResult {
  const selected = computed(() => (state.selectedIndex() === index ? 'true' : undefined));
  // Whole-attribute interpolation only: static prefix + computed suffix in
  // one attribute is a partial interpolation and throws, so the class runs
  // through the kit's cls/cx helper as a single computed.
  const highlight = computed(() =>
    cls(
      cx('oc-tag-suggestion', state.selectedIndex() === index ? 'oc-tag-suggestion--selected' : ''),
    ),
  );
  return html`<button
    type="button"
    role="option"
    aria-selected="${selected}"
    class="${highlight}"
    onmousedown=${(event: MouseEvent) => event.preventDefault()}
    onclick=${() => onPick(suggestion)}
  >
    ${suggestion}
  </button>`;
}

/** The suggestion list under the entry input; re-renders on filtering. */
function suggestionList(
  filtered: Computed<string[]>,
  visible: Computed<boolean>,
  state: TagEntryState,
  onPick: (tag: string) => void,
): TemplateResult {
  const rows = computed(() =>
    filtered().map((tag, index) => suggestionRow(tag, index, state, onPick)),
  );
  const hidden = computed(() => (visible() ? undefined : 'true'));
  return html`<div
    class="oc-tag-suggestions"
    role="listbox"
    aria-label="Tag suggestions"
    hidden="${hidden}"
  >
    ${rows}
  </div>`;
}

/** True while the suggestion list should be on screen. */
function createVisibility(state: TagEntryState, filtered: Computed<string[]>): Computed<boolean> {
  return computed(() => !state.dismissed() && state.entryValue() !== '' && filtered().length > 0);
}

/** Adds a tag (dedupe), then clears the entry and re-arms the list. */
function createAddTag(tags: TagsFieldApi, existing: () => string[], state: TagEntryState) {
  return (tag: string): void => {
    const trimmed = tag.trim();
    if (trimmed !== '' && !existing().includes(trimmed)) tags.addItem(trimmed);
    state.entryValue.set('');
    state.selectedIndex.set(-1);
    state.dismissed.set(false);
  };
}

/** True for the two keys the suggestion navigation consumes. */
function isArrowKey(key: string): key is 'ArrowDown' | 'ArrowUp' {
  return key === 'ArrowDown' || key === 'ArrowUp';
}

/** Arrow navigation across the visible suggestions; prevents default on move. */
function handleArrowKey(ctx: KeyHandlerContext, event: KeyboardEvent): void {
  if (!isArrowKey(event.key) || !ctx.visible() || ctx.filtered().length === 0) return;
  const next = moveSuggestionIndex(event.key, ctx.state.selectedIndex(), ctx.filtered().length);
  ctx.state.selectedIndex.set(next);
  event.preventDefault();
}

/** Enter: add the highlighted suggestion, else the trimmed entry. */
function handleEnterKey(ctx: KeyHandlerContext, event: KeyboardEvent): void {
  event.preventDefault();
  const tag = resolveEnterTag(
    ctx.visible(),
    ctx.state.selectedIndex(),
    ctx.filtered(),
    ctx.state.entryValue(),
  );
  if (tag !== '') ctx.addTag(tag);
}

/** Backspace on an empty entry removes the last chip. */
function handleBackspaceKey(ctx: KeyHandlerContext): void {
  if (ctx.state.entryValue() !== '' || ctx.existing().length === 0) return;
  ctx.tags.removeAt(ctx.existing().length - 1);
}

/** The tags field's key dispatch: arrows, Enter, Backspace, Escape. */
function createKeyHandler(ctx: KeyHandlerContext): (event: KeyboardEvent) => void {
  return (event: KeyboardEvent): void => {
    if (isArrowKey(event.key)) {
      handleArrowKey(ctx, event);
      return;
    }
    if (event.key === 'Enter') {
      handleEnterKey(ctx, event);
      return;
    }
    if (event.key === 'Backspace') {
      handleBackspaceKey(ctx);
      return;
    }
    if (event.key === 'Escape' && ctx.visible()) ctx.state.dismissed.set(true);
  };
}

/** Entry-focus handlers: lazy suggestion load, dismiss on blur, re-arm on input. */
function createInputHandlers(
  deps: TagEntryDeps,
  state: TagEntryState,
): { onfocus: () => void; onblur: () => void; oninput: () => void } {
  return {
    onfocus: () => deps.ensureSuggestions(),
    onblur: () => {
      state.dismissed.set(true);
      state.selectedIndex.set(-1);
    },
    oninput: () => {
      state.dismissed.set(false);
      state.selectedIndex.set(-1);
    },
  };
}

/** Enter-to-add entry, key navigation and the suggestion list, in one field. */
export function tagsField(form: FormApi<TodoFormValues>, deps: TagEntryDeps): TemplateResult {
  const tags = form.fields.tags!;
  const state: TagEntryState = {
    entryValue: signal<string>(''),
    selectedIndex: signal<number>(-1),
    dismissed: signal<boolean>(false),
  };
  const existing = currentTagValues(tags);
  const filtered = computed(() =>
    filterTagSuggestions(deps.suggestions(), state.entryValue(), existing()),
  );
  const visible = createVisibility(state, filtered);
  const addTag = createAddTag(tags, existing, state);
  const keyHandler = createKeyHandler({ tags, state, filtered, visible, existing, addTag });
  const handlers = createInputHandlers(deps, state);
  const errorText = computed(() => tags.error() ?? '');
  const invalid = computed(() => (tags.error() === undefined ? undefined : 'true'));

  return html`<div class="oc-field">
    <label class="oc-field__label">Tags</label>
    ${tagChips(tags)}
    <input
      class="oc-field__input"
      aria-label="Add tag"
      placeholder="tags"
      value="${state.entryValue}"
      onfocus=${handlers.onfocus}
      onblur=${handlers.onblur}
      oninput=${handlers.oninput}
      onkeydown=${keyHandler}
    />
    ${suggestionList(filtered, visible, state, addTag)}
    <span class="oc-field__error" aria-invalid="${invalid}" role="alert">${errorText}</span>
  </div>`;
}
