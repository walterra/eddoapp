/**
 * Tag and context filters: chips plus suggestions.
 *
 * React parity: TagFilter and EddoContextFilter (src/components/
 * tag_filter.tsx, eddo_context_filter.tsx). Each dropdown shows the
 * selected items as removable chips, a "Clear all" action, and the
 * suggestion list of known values; toggling an entry adds/removes it.
 * Suggestions come from the todos aggregations (contexts/tags resources).
 */

import { computed, html, keyed, type Computed, type TemplateResult } from '@orditojs/core';

import { filterDropdown } from './filter_dropdown';

/** One chip filter's reactive inputs. */
interface ChipFilterDeps {
  /** Known values offered as suggestions. */
  readonly available: Computed<string[]>;
  /** Currently selected values. */
  readonly selected: Computed<string[]>;
  /** Toggles one value. */
  readonly onToggle: (value: string) => void;
  /** Clears the selection. */
  readonly onClear: () => void;
}

/** Class hooks per filter kind (styled by the host stylesheet). */
interface ChipClasses {
  readonly chip: string;
  readonly option: string;
  readonly dataAttr: 'data-tag' | 'data-context';
}

/** Builds the suggestion list with the right data attribute per kind. */
function suggestionList(
  classes: ChipClasses,
  available: Computed<string[]>,
  selected: Computed<string[]>,
  onToggle: (value: string) => void,
): TemplateResult {
  return html`<div class="ob-filter__suggestions">
    ${keyed(available, { key: (value) => value }, (value) => {
      const pressed = computed(() => String(selected().includes(value)));
      const toggle = () => onToggle(value);
      return classes.dataAttr === 'data-tag'
        ? html`<button
            type="button"
            class=${classes.option}
            data-tag=${value}
            aria-pressed=${pressed}
            onclick=${toggle}
          >
            ${value}
          </button>`
        : html`<button
            type="button"
            class=${classes.option}
            data-context=${value}
            aria-pressed=${pressed}
            onclick=${toggle}
          >
            ${value}
          </button>`;
    })}
  </div>`;
}

/** Builds the selected-chips row with the right data attribute per kind.
 *
 * Attribute names cannot be interpolated in ordito templates, so the chip
 * is chosen between two literal templates (same constraint as
 * views/board/board_header.ts).
 */
function chipRow(classes: ChipClasses, deps: ChipFilterDeps): TemplateResult {
  const count = computed(() => deps.selected().length);
  const chips = computed(() => deps.selected().map((value) => ({ value })));
  const keyedChips = keyed(chips, { key: (chip) => chip.value }, (chip) =>
    classes.dataAttr === 'data-tag'
      ? html`<button
          type="button"
          class=${classes.chip}
          data-tag=${chip.value}
          onclick=${() => deps.onToggle(chip.value)}
        >
          ${chip.value} ✕
        </button>`
      : html`<button
          type="button"
          class=${classes.chip}
          data-context=${chip.value}
          onclick=${() => deps.onToggle(chip.value)}
        >
          ${chip.value} ✕
        </button>`,
  );
  return html`<div class="ob-filter__chips" hidden=${computed(() => count() === 0)}>
    ${keyedChips}
  </div>`;
}

/** Builds the chip panel shared by the tag and context filters. */
function chipPanel(title: string, classes: ChipClasses, deps: ChipFilterDeps): TemplateResult {
  const count = computed(() => deps.selected().length);
  return html`<div class="ob-filter__panel-header">
      <span>${title}</span>
      <button
        type="button"
        class="ob-filter__clear"
        hidden=${computed(() => count() === 0)}
        onclick=${deps.onClear}
      >
        Clear all
      </button>
    </div>
    ${chipRow(classes, deps)}
    ${suggestionList(classes, deps.available, deps.selected, deps.onToggle)}`;
}

/** Builds the tag filter dropdown. */
export function tagFilter(deps: ChipFilterDeps): TemplateResult {
  return filterDropdown({
    label: 'Tags',
    count: computed(() => deps.selected().length),
    active: computed(() => deps.selected().length > 0),
    panel: chipPanel(
      'Tags',
      { chip: 'ob-tag-chip', option: 'ob-tag-option', dataAttr: 'data-tag' },
      deps,
    ),
  });
}

/** Builds the context filter dropdown. */
export function contextFilter(deps: ChipFilterDeps): TemplateResult {
  return filterDropdown({
    label: 'Context',
    count: computed(() => deps.selected().length),
    active: computed(() => deps.selected().length > 0),
    panel: chipPanel(
      'Context',
      { chip: 'ob-context-chip', option: 'ob-context-option', dataAttr: 'data-context' },
      deps,
    ),
  });
}
