import { ThemeProvider } from 'flowbite-react';
import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { effect, effectScope } from '@orditojs/core';

import { ThemeInit } from '../../../.flowbite-react/init';
import { Eddo } from './eddo';
import './eddo.css';
import { customFlowbiteTheme } from './flowbite_theme';
import { injectUiStyles } from './ordito/shell/style_injection';
import { authState, type AuthToken } from './ordito/views/auth/auth_state';
import { mountAuthView } from './ordito/views/auth/auth_view';
import { initTelemetry } from './telemetry';

// Initialize OpenTelemetry before React renders to capture page load metrics
initTelemetry();

// Style the ordito views (oc-* classes) before the auth screen mounts.
injectUiStyles();

// Ensure the root element exists
const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element not found');
}

/** Ordito login/register screen mounted into its placeholder. */
function OrditoAuthScreen() {
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = containerRef.current;
    return el === null ? undefined : mountAuthView(el);
  }, []);
  return <div ref={containerRef} />;
}

/**
 * Mirrors the auth-state token signal into React state (eddo.tsx's
 * useFilterBarSnapshot idiom): the ordito auth state owns the token; this
 * hook re-renders on every committed write, and the scope disposes the
 * effect on unmount.
 */
function useAuthToken(): AuthToken | null {
  const [token, setToken] = useState<AuthToken | null>(() => authState.token.peek());
  useEffect(() => {
    const scope = effectScope();
    scope.run(() => {
      effect(() => {
        setToken(authState.token());
      });
    });
    return () => scope.dispose();
  }, []);
  return token;
}

/**
 * Auth gate: renders the ordito auth view until a token is present, then
 * the authenticated app. Hydrates the stored token once per mount; the
 * hydration itself is idempotent (StrictMode re-runs are safe).
 */
function AppGate() {
  const token = useAuthToken();
  useEffect(() => {
    authState.hydrate();
  }, []);
  if (token === null) {
    return <OrditoAuthScreen />;
  }
  return <Eddo />;
}

// Create and render the React app
const root = createRoot(rootElement);
root.render(
  <StrictMode>
    <ThemeProvider theme={customFlowbiteTheme}>
      <ThemeInit />
      <AppGate />
    </ThemeProvider>
  </StrictMode>,
);
