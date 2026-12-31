# @eddo/core-shared

## 0.13.1

No changes in this release.

## 0.13.0

No changes in this release.

## 0.12.0

No changes in this release.

## 0.11.0

## 0.10.1

## 0.10.0

## 0.9.0

## 0.8.0

## 0.7.0

## 0.6.0

### Minor Changes

- [#426](https://github.com/walterra/eddoapp/pull/426) [`f937285`](https://github.com/walterra/eddoapp/commit/f9372853bb347b07adc1e47ba037ad89fce461b1) - Add optional message field to audit log entries for human-readable activity descriptions

## 0.5.0

## 0.4.0

## 0.3.0

## 0.1.0

### Minor Changes

- a077c52: Add externalId field for GitHub issue sync with parsing utilities and MCP server support
- 879e1bc: Add tag-based repeat behavior for todos: gtd:calendar repeats from due date, gtd:habit repeats from completion date

### Patch Changes

- 20bc6a1: Update ESLint rules, dependencies, and CI configuration
- 462b542: Consolidate database structure definitions into core-shared package
- edaf174: Add filter state persistence - todo filters (tags, contexts, status, time range, date) now persist across page reloads
- be00d90: Add GitHub issue synchronization feature with automatic syncing of assigned issues to todos. Includes configurable sync intervals, force resync capability, SSO organization support, and smart change detection to minimize database writes.
- 600932a: Migrate to prettier-plugin-organize-imports for improved import formatting
- a309824: Add thermal printer support for daily briefings on Epson TM-m30III
- 9e3dd6a: Split monolithic \_design/todos into separate design documents
