# ordito_react — React↔ordito interop (via @orditojs/react-adapter)

The hooks formerly maintained here are superseded by the upstream
`@orditojs/react-adapter` package (0.1.0), which publishes this same layer:
`useOrditoResource`, `useOrditoSignal`, `useOrditoMutation`, and
`subscribeViaEffect`. This module is now a thin re-export barrel over the
package; importers keep importing from `ordito_react` unchanged.

## API deltas versus the former local hooks

- `useOrditoResource` returns `UseOrditoResourceResult<T>`:
  `{ data, status, error, isFetching, refresh() }`. Unlike the deleted local
  hook, it never fetches on subscribe — trigger loads with `refresh()` or a
  tracked read elsewhere in the graph. `isFetching` is an approximation
  (walterra/ordito#122 workaround) until core exposes a fetching flag.
- `useOrditoMutation` returns `UseOrditoMutationResult<I, O>`:
  `{ isPending, error, data, status, invoke(), reset() }` with
  `MutationStatus = 'idle' | 'pending' | 'success' | 'error'`. The error is
  `undefined` (not `null`) before the first run and after success or
  `reset()`. Settled results are tracked hook-locally until core exposes a
  settled-result channel.
- `useOrditoSignal` is unchanged in shape: `useSyncExternalStore` over the
  signal's `Versioned` surface.

## The single-kernel-instance rule (walterra/ordito#103)

The ordito kernel tracks dependencies through a module-global collector and
a per-module scheduler queue. Two copies of `@orditojs/core` in one bundle
means two kernels: a signal write in copy A never wakes an effect reading
copy B, and resources fork into separate caches. Every package in the app
must therefore resolve to ONE `@orditojs/core` instance:

- `@orditojs/core` is a peerDependency of companion packages (including
  `@orditojs/react-adapter`), not their own dependency.
- In this repo: `pnpm-workspace.yaml` pins `'@orditojs/core': '0.11.0'` via
  `overrides`, so the adapter's peer resolves to the same kernel instance
  web-client links.
- ordito 0.11.0 ships an instance identity guard: core `console.warn`s once
  at load time when more than one copy is loaded. Treat that warning as a
  build error, not noise.
- Symptom if a duplicate kernel slips through: hooks silently never
  re-render on writes, and `peek()` values diverge between call sites.
  Verify with `pnpm why @orditojs/core` from `packages/web-client` — the
  tree must report exactly one version — and keep
  `resolve.dedupe` listing `@orditojs/core` if any companion package ships
  its own copy.

## Usage

```tsx
import { useOrditoResource, useOrditoSignal } from 'ordito_react';

const TODO_LIST = resource(fetchTodos, { key: resourceKey('todos', 'list') });

function TodoList() {
  const { data, status, refresh } = useOrditoResource(TODO_LIST);
  if (status === 'pending') return <Spinner />;
  if (status === 'errored') return <ErrorNotice />;
  return <ul>{data?.map(renderTodo)}</ul>;
}
```

Resources and mutations must be referentially stable across renders:
create them at module level or memoize on stable inputs.

The `swr` window defaults to ordito's own default (0). The settle-triggered
background refetch race is fixed upstream (walterra/ordito#123): a read that
wakes on a fetch's own settle commit answers with no refetch. Mutations with
optimistic writes hold background revalidation while the optimistic write is
live. Standalone `updateResource` writes (streams) are not protected — pin a
nonzero `swr` window sized to the server's settle time on keys that accept
them, via the `swr` option of `resource()`.

## Files

- `index.ts` — re-export barrel over `@orditojs/react-adapter` (public
  surface; path kept stable for importers).
- `use_ordito_resource.test.tsx`, `use_ordito_mutation.test.tsx`,
  `use_ordito_signal.test.tsx` — tests exercising the package through
  eddo's usage.
