import { trace } from '@opentelemetry/api';

/** Replaces URL attributes on the active HTTP span for credential-bearing callbacks. */
export function redactActiveHttpUrl(path: string): void {
  trace.getActiveSpan()?.setAttributes({
    'url.full': path,
    'url.path': path,
    'url.query': '',
    'http.url': path,
    'http.target': path,
  });
}
