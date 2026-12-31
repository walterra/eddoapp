# Ordito app-shell integration

The `shell/` modules let the React app host ordito views incrementally. The
React app keeps full ownership of its lifecycle; ordito code never touches
`eddo.tsx` itself. This doc is the exact change the maintainer applies.

## The two-line change to `eddo.tsx`

One import plus one hook line inside `AuthenticatedApp` (the hook must sit
before the `if (!isAuthenticated)` early return so hook order stays stable):

```diff
--- a/packages/web-client/src/eddo.tsx
+++ b/packages/web-client/src/eddo.tsx
@@ -19,6 +19,7 @@
 import { UserTimeZoneProvider } from './hooks/use_user_timezone';
 import { useViewPreferences } from './hooks/use_view_preferences';
+import { mountOrditoIslands } from './ordito/shell/ordito_islands';

@@ function AuthenticatedApp({...}: AuthenticatedAppProps) {
   const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
   useEffect(() => {
     if (!isAuthenticated) setAuthMode('login');
   }, [isAuthenticated]);
+  useEffect(() => (isAuthenticated ? mountOrditoIslands(document.body) : undefined), [isAuthenticated]);
```

What you get:

- The `/api/changes` SSE bridge starts on first access (lazily, via the
  singleton runtime) and invalidates all cached `["todos", ...]` resources.
- `@orditojs/ui-components` styles inject once into `<head>`.
- Every element marked `<div data-ordito-island="<name>" />` in the
  authenticated tree mounts its ordito view. Without markers (or without
  registrations) this is a harmless no-op — that is why it is safe to enable
  before any view exists.
- On logout (or unmount) the returned disposer tears every mounted island
  down: templates, effects, listeners, and resources die with it.

## Adding a view (per-view registration)

View modules register themselves lazily so their code splits into its own
chunk; the import only resolves when a matching marker first mounts.

```ts
// packages/web-client/src/ordito/views/todo_week_impl.ts — the view chunk
import { mount } from '@orditojs/core';

import { todoWeek } from './todo_week';

/** Island mount factory: paints todoWeek into el, returns its teardown. */
export function todoWeekView(el: Element): () => void {
  return mount(todoWeek(), el);
}
```

```ts
// packages/web-client/src/ordito/views/todo_week.ts — registration, imported
// once from anywhere already in the bundle
import { registerIsland } from '../shell/ordito_islands';

registerIsland('todo-week', () => import('./todo_week_impl').then((m) => m.todoWeekView));
```

Import the registration once from anywhere already in the bundle (or from a
`views/index.ts` pulled in by the same two-line change later). In host React
markup, drop in the marker:

```tsx
<div data-ordito-island="todo-week" />
```

## Lifecycle rules

- `mountOrditoIslands(root)` is idempotent: core tracks mounted elements
  globally, so re-scans mount nothing and their disposers are no-ops. The
  first disposer remains the owner of the teardown.
- The runtime scope (`runInOrditoScope`) owns anything created during mount;
  `disposeOrditoRuntime()` (logout, HMR teardown) closes the bridge and
  disposes the scope. A later `getOrditoRuntime()` recreates it.
- A view whose module import resolves after its marker unmounted never
  renders; its teardown is dropped.

## OTEL correlation (documented pattern)

Ordito effects capture the async context active at creation time and restore
it around every later scheduled run. Wrap the mount call so effects created
during mount — and the fetches they trigger — inherit the interaction's
trace context:

```ts
import { context, propagation } from '@opentelemetry/api';
import { runInCorrelatedScope } from './ordito/shell/ordito_runtime';

const carrier = propagation.extract(context.active(), event);
runInCorrelatedScope(carrier, () => mountOrditoIslands(hostElement));
```

Inside the wrapped body, anything ordito runs later (effect re-runs, wrapped
listener dispatches) restores the same context, so fetch spans started there
correlate with the originating interaction. With the two-line change above
(no event carrier available at mount time) the correlation simply stays
empty — zero overhead.
