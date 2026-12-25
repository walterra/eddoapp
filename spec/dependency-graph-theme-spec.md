# Dependency Graph Theme Spec

## Goal

Define a focused dependency-mode theme for the React Flow graph.

## Scope

Applies only when `dependencyRootTodoId` is set.

Includes:

- Todo node visuals
- Dependency edges (`parent -> child`, `blockedBy`)
- Canvas background
- Interaction states
- Focused-mode legend and controls styling

Excludes:

- Full graph mode visuals
- Metadata, file, and user nodes
- Layout algorithm changes
- Data model changes

## Design Principles

- Preserve information density without visual noise.
- Use soft cards on a structured canvas.
- Use edge color and stroke to encode relationship meaning.
- Keep motion short and informative.
- Keep high contrast in light and dark mode.

## Visual Tokens

### Canvas

| Token                 | Light            | Dark             | Usage            |
| --------------------- | ---------------- | ---------------- | ---------------- |
| `dep.canvas.bg`       | `#eef3f7`        | `#0f172a`        | Graph background |
| `dep.canvas.dot`      | `#b8c7d6` at 45% | `#334155` at 55% | Dot grid         |
| `dep.canvas.dot.size` | `2px`            | `2px`            | Dot diameter     |
| `dep.canvas.dot.gap`  | `16px`           | `16px`           | Dot spacing      |

### Node Card

| Token               | Light                              | Dark                             | Usage             |
| ------------------- | ---------------------------------- | -------------------------------- | ----------------- |
| `dep.node.bg`       | `#ffffff`                          | `#111827`                        | Card surface      |
| `dep.node.border`   | `#dbe4ee`                          | `#334155`                        | Card border       |
| `dep.node.shadow`   | `0 2px 8px rgba(15, 23, 42, 0.10)` | `0 4px 12px rgba(0, 0, 0, 0.35)` | Elevation         |
| `dep.node.title`    | `#111827`                          | `#f8fafc`                        | Title text        |
| `dep.node.meta`     | `#64748b`                          | `#94a3b8`                        | Secondary text    |
| `dep.node.radius`   | `10px`                             | `10px`                           | Card radius       |
| `dep.node.padding`  | `12px`                             | `12px`                           | Internal spacing  |
| `dep.node.minWidth` | `240px`                            | `240px`                          | Readability floor |

### State Tokens

| Token                          | Light     | Dark      | Usage                 |
| ------------------------------ | --------- | --------- | --------------------- |
| `dep.state.focus.ring`         | `#38bdf8` | `#38bdf8` | Selected/focused node |
| `dep.state.hover.border`       | `#93c5fd` | `#60a5fa` | Hover affordance      |
| `dep.state.completed.badge.bg` | `#dcfce7` | `#14532d` | Completed badge       |
| `dep.state.completed.badge.fg` | `#166534` | `#bbf7d0` | Completed badge text  |
| `dep.state.blocked.badge.bg`   | `#fee2e2` | `#7f1d1d` | Blocked badge         |
| `dep.state.blocked.badge.fg`   | `#991b1b` | `#fecaca` | Blocked badge text    |

### Edge Tokens

| Token                     | Light                 | Dark      | Usage                                   |
| ------------------------- | --------------------- | --------- | --------------------------------------- |
| `dep.edge.parent.stroke`  | `#94a3b8`             | `#64748b` | Parent-child edge                       |
| `dep.edge.blocker.stroke` | `#22c55e`             | `#22c55e` | Active blocker edge                     |
| `dep.edge.blocked.stroke` | `#ef4444`             | `#ef4444` | Edge from blocking todo that is pending |
| `dep.edge.done.stroke`    | `#9ca3af`             | `#6b7280` | Edge linked to completed blocker        |
| `dep.edge.width`          | `2px`                 | `2px`     | Base stroke width                       |
| `dep.edge.dash`           | `4 4`                 | `4 4`     | Dashed pattern for blocker semantics    |
| `dep.edge.label.bg`       | `#16a34a` / `#dc2626` | same      | Relation badge background               |
| `dep.edge.label.fg`       | `#ffffff`             | `#ffffff` | Relation badge text                     |

## Node Specification

### Card Anatomy

Each dependency todo node renders as a compact card:

1. Header: title (single line clamp) + status badge
2. Subheader: context and due date
3. Footer: tags summary and relationship summary

### Content Rules

- Title: max 56 chars before truncation.
- Context: show raw `todo.context`.
- Due: show localized date when present.
- Tags: show up to 2 tags, then `+N`.
- Relationship summary: show `blockedBy` count and child count.

### Size and Spacing

- Base size: auto-height card, fixed min width.
- Node spacing remains layout-controlled; theme does not force position.
- Keep handles centered and invisible to match current graph interaction.

## Edge Specification

### Relationship Encoding

- Parent-child: neutral curved solid line.
- Blocker (active): curved dashed line with green relation badge.
- Blocked-by-pending blocker: curved dashed line with red relation badge.
- Blocked-by-completed blocker: neutral solid fallback.

### Badge Text

Current data model has no numeric dependency strength.

Use semantic labels instead of fabricated scores:

- `parent`
- `blocks`
- `unblocked`

## Interaction States

### Node States

- Default: base card tokens.
- Hover: border highlight + stronger shadow.
- Highlighted (from table hover context): focus ring and 1.02 scale.
- Selected (click): same as highlighted with persistent ring.
- Completed: completed badge and reduced title contrast.

### Edge States

- Default: by relationship token.
- Hover (on connected node): increase width to `3px`.
- Animated: disable continuous animation in dependency mode.

### Motion

- Hover transition: `180ms ease-out`.
- Selection transition: `220ms ease-out`.
- Avoid pulsing animations in default state.

## Focused Dependency Mode Behavior

- Render only todos in the connected dependency component from the selected root.
- Keep existing row action menu on nodes (`showActions: true`).
- Keep `Back to table` button unchanged.
- Keep zoom controls; style them with dependency tokens.
- Legend in dependency mode lists only todo node state and dependency edge types.

## Accessibility

- Maintain 4.5:1 text contrast for all node text.
- Maintain 3:1 contrast for non-text state indicators.
- Keep visible keyboard focus ring on actionable node controls.
- Ensure status is never encoded by color alone; include badge text.

## Extension Points (Current Code)

- `packages/web-client/src/components/todo_graph_data.ts`
  - Dependency mode switch already exists (`dependencyRootTodoId`).
  - Sets `showActions: true` for dependency todo nodes.
- `packages/web-client/src/components/todo_graph_themed_nodes.tsx`
  - `ThemedTodoNode` bridges React Flow nodes to theme-provided node components.
  - Action menu behavior is already dependency-mode compatible.
- `packages/web-client/src/components/todo_graph_themed_edge.tsx`
  - `ThemedEdge` delegates rendering to `theme.Edge`.
  - Edge visual semantics can change without data-layer changes.
- `packages/web-client/src/components/todo_graph_renderer.tsx`
  - Applies `theme.classPrefix`, `theme.controlsClassName`, and `theme.Background`.
  - Keeps layout and interaction plumbing theme-agnostic.
- `packages/web-client/src/components/todo_graph/themes/index.ts`
  - Theme registry and lazy loading entry point.
  - Theme selector metadata source.

## Implementation Plan

1. Add new theme module: `packages/web-client/src/components/todo_graph/themes/dependency_canvas/`.
2. Add theme registration in `themes/index.ts` and selector metadata.
3. Add focused-mode node component variant in theme nodes.
4. Add dependency edge variant with semantic badges.
5. Add canvas background with dotted pattern token values.
6. Add dependency-specific legend configuration.
7. Keep layout and graph data unchanged for first iteration.

## Validation Checklist

- Theme appears in selector and persists across refresh.
- Theme applies only visual changes, no data regressions.
- Dependency mode shows card nodes and semantic edge badges.
- Blocker states render distinct green/red/neutral semantics.
- Hover and highlight states are visible and stable.
- Light and dark mode contrast passes manual inspection.
- No React Flow warnings in console during interaction.

## Non-Goals for First Iteration

- Numeric edge scoring UI.
- Full graph parity with dependency card visuals.
- Automatic layout tuning for dense dependency clusters.
- New backend fields for dependency strength.
