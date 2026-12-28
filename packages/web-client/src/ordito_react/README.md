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
- Symptom of a duplicate kernel: hooks silently never re-render on writes,
  and `peek()` values diverge between call sites. Check with
  `pnpm why @orditojs/core` — the dependency tree must resolve to one
  version, and bundler dedupe (`resolve.dedupe`) must list `@orditojs/core`
  if any companion package ships its own copy.

## Hooks

### `useOrditoResource<T>(source: Resource<T>): OrditoResourceResult<T>`

Subscribes a component to a resource's `{ data, status, error }` state via
`useSyncExternalStore`. Re-renders on every state commit; unsubscribes on
unmount. Snapshots come from untracked `peek()` reads — renders never fetch;
only the subscription's kernel effect performs the tracked read that starts
the fetch.

```tsx
const TODO_LIST = resource(fetchTodos, { key: resourceKey('todos', 'list'), swr: 30_000 });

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

Use a nonzero `swr` window. With `swr: 0` (the ordito default) every tracked
read marks the entry stale and fires a background refetch, which races and
overwrites concurrent client writes (last-writer semantics). Size the window
to the server's settle time; see the `swr` option docs in `@orditojs/core`.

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

Mirrors a plain kernel signal into React state. Signals implement
`Versioned` (`subscribe` + version), so this hook subscribes directly — no
effect bridge. Used by the filter-bar view-mode bridge.

```tsx
const VIEW_MODE = signal<'list' | 'grid'>('list');

function ViewBadge() {
  const mode = useOrditoSignal(VIEW_MODE);
  return <span>{mode}</span>;
}
```

Object.is-equal writes notify nothing and never re-render.

## How the bridges work

`Signal` exposes `subscribe` (the `Versioned` interface), but `Resource`
does not — its internal state signal is private (walterra/ordito#113).
`Mutation.pending` is a kernel Signal at runtime, but its type hides
`subscribe`. For both, `effect_bridge.ts` adapts a tracked read into a
`useSyncExternalStore` subscribe function by running the read inside a
scoped kernel effect: the effect records the read's dependencies, re-runs
batched on the kernel scheduler when they change, and calls the React
store-change handler after each run. Unmounting disposes the effect's scope,
which removes the subscriptions.

## Files

- `effect_bridge.ts` — tracked-read → subscribe adapter (effect + scope).
- `use_ordito_resource.ts` — resource hook.
- `use_ordito_mutation.ts` — mutation hook.
- `use_ordito_signal.ts` — signal hook.
- `index.ts` — public surface.
