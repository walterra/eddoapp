# Auth screens: parity notes

Port of the React login/register screens (`src/components/login.tsx`,
`register.tsx`) and the `AuthProvider` (`src/hooks/use_auth.tsx`) to the
ordito auth state (`auth_state.ts`), the ordito auth view (`auth_view.ts`)
and the client-side gate (`client.tsx`).

## Implemented

- Token ownership: `auth_state.ts` owns the JWT — hydrated from
  localStorage (`authToken`, JSON `{ token, username, expiresIn }`),
  validated with `isTokenExpired`, persisted by login/register in the
  same format, and re-checked on a 60s interval. The telemetry user
  context follows the token username.
- Endpoints and payloads: `POST /auth/login`
  (`{ username, password, rememberMe }`) and `POST /auth/register`
  (`{ username, email, password, telegramId? }`); the register error
  fallbacks (`Registration failed`, `Network error occurred`) and the
  `isAuthenticating` flag match the AuthProvider.
- Validation and messages: `auth_view_schema.ts` reproduces the React
  rules and banner messages exactly (single form-level message, in the
  React check order).
- Password-manager hints: the fields forward `autocomplete` tokens
  (`username`, `email`, `current-password`, `new-password`) through
  `field()`'s control attributes (@orditojs/ui-components 0.3.0).
- Mode toggle: `mountAuthView` owns the login/register mode; switching
  disposes and remounts the active template, so form values and the
  banner reset like the React remount.
- React bridge: `use_auth_state.ts` mirrors the singleton into React
  hooks/components via `useOrditoSignal`; `client.tsx` gates the app on
  the token signal (auth view vs `<Eddo/>`).

## Parity gaps

- Checkbox: the remember-me control is hand-wired because `field()` has
  no checkbox field type (walterra/ordito#124).
- Submit button state: the React forms disable inputs and swap the
  button label while authenticating; the ordito view guards double
  submits with a local flag instead — `button()` takes static options
  and `field()` exposes no disabled binding. The authenticated swap
  replaces the screen on success either way.
- Styling: the React screens use flowbite-react `Card`/`Button`/
  `TextInput`; the ordito view uses the kit's `oc-*` classes plus the
  same layout utility classes. Visuals differ slightly by design (the
  ordito look replaces flowbite).
