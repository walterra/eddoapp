# ordito_react — React↔ordito interop

React hooks that consume ordito state directly, replacing TanStack Query as
the data layer for web-client. React is the view; the ordito kernel is the
single source of reactive truth.

## The single-kernel-instance rule (walterra/ordito#103)

The ordito kernel tracks dependencies through a module-global collector and
a per-module scheduler queue. Two copies of `@orditojs/core` in one bundle
means two kernels: a signal write in copy A never wakes an effect reading
copy B, and resources fork into separate caches. Every package in the app
must therefore resolve to ONE `@orditojs/core` instance:

- `@orditojs/core` is a peerDependency of companion packages, not their own
  dependency (walterra/ordito#103).
- In this repo: never add `@orditojs/core` to a package that only consumes
  what web-client passes it; import it from the web-client-owned module
  graph.
- ordito 0.11.0 ships an instance identity guard: core `console.warn`s once
  at load time (with the dedupe recipe) when more than one copy of
  `@orditojs/core` is loaded. Treat that warning as a build error, not noise.
- Symptom if a duplicate kernel slips through: hooks silently never
  re-render on writes, and `peek()` values diverge between call sites.
  Check with `pnpm why @orditojs/core` — the dependency tree must resolve
  to one version, and bundler dedupe (`resolve.dedupe`) must list
  `@orditojs/core` if any companion package ships its own copy.

## Hooks

### `useOrditoResource<T>(source: Resource<T>): OrditoResourceResult<T>`

Subscribes a component to a resource's `{ data, status, error }` state via
`useSyncExternalStore`. Since ordito 0.11.0 `Resource` extends `Versioned`
(walterra/ordito#113), so the subscription is direct:
`useSyncExternalStore(res.subscribe, res.peek)`. The subscribe callback
performs one tracked-read kick that starts the initial fetch; renders never
fetch because snapshots read `peek()`.

```tsx
const TODO_LIST = resource(fetchTodos, { key: resourceKey('todos', 'list') });

function TodoList() {
  const { data, status, error } = useOrditoResource(TODO_LIST);
  if (status === 'pending') return <Spinner />;
  if (status === 'errored') return <ErrorNotice error={error} />;
  return <ul>{data?.map(renderTodo)}</ul>;
}
```

The resource must be referentially stable across renders: create it at
module level (as above) or memoize it on stable inputs. A fresh `resource()`
call per render re-subscribes every render.

The `swr` window defaults to ordito's own default (0). The settle-triggered
background refetch race is fixed upstream (walterra/ordito#123): a read that
wakes on a fetch's own settle commit answers with no refetch. Mutations with
optimistic writes hold background revalidation while the optimistic write is
live. Standalone `updateResource` writes (streams) are not protected — pin a
nonzero `swr` window sized to the server's settle time on keys that accept
them, via the `swr` option of `resource()`.

### `useOrditoMutation<I, O>(source: Mutation<I, O>): OrditoMutationResult<I, O>`

Mirrors the mutation's tracked `pending` flag into React state and wraps
`run()` in `invoke()`:

```ts
interface OrditoMutationResult<I, O> {
  isPending: boolean; // true while any run is in flight
  error: unknown; // last invoke error; null when clean
  invoke: (input: I) => Promise<O>; // runs the mutation; rejects on failure
}
```

```tsx
const COMPLETE_TODO = mutation((id: string) => completeTodo(id), {
  invalidates: [TODO_LIST],
});

function CompleteButton({ id }: { id: string }) {
  const { isPending, invoke } = useOrditoMutation(COMPLETE_TODO);
  return (
    <button disabled={isPending} onClick={() => invoke(id).catch(report)}>
      …
    </button>
  );
}
```

`invoke` records the failure in `error` state and rethrows, so callers can
handle errors locally. Concurrent runs compose per ordito semantics:
`isPending` stays true until the last concurrent run ends. As with
resources, the mutation must be referentially stable.

### `useOrditoSignal<T>(source: Signal<T>): T`

Mirrors a plain kernel signal into React state via its `Versioned`
subscription surface. Used by the filter-bar view-mode bridge.

```tsx
const VIEW_MODE = signal<'list' | 'grid'>('list');

function ViewBadge() {
  const mode = useOrditoSignal(VIEW_MODE);
  return <span>{mode}</span>;
}
```

Object.is-equal writes notify nothing and never re-render.

## How the subscriptions work

Since ordito 0.11.0 every reactive surface consumed here implements
`Versioned` (`subscribe` + monotonic `version`) directly:

- `Resource` passes the subscription surface through from its internal
  state signal (walterra/ordito#113), so the resource hook subscribes with
  `res.subscribe` and snapshots with `res.peek`.
- `Mutation.pending` is typed as `Versioned` on top of its `()`/`peek()`
  reads, so the mutation hooks subscribe with `pending.subscribe`.
- `Signal` has always implemented `Versioned`.

The old effect-bridge (`subscribeViaEffect`, a tracked read run inside a
scoped kernel effect) existed only to work around the missing `subscribe`
surface; it is deleted. `fetch_tracker.ts` stays: `ResourceState` still has
no "fetching" flag (walterra/ordito#122), so isFetching reads mirror the
tracker's inflight map.

## Files

- `use_ordito_resource.ts` — resource hook.
- `use_ordito_mutation.ts` — mutation hook.
- `use_ordito_signal.ts` — signal hook.
- `index.ts` — public surface.
