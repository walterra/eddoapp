import type { StreamOptions } from '@earendil-works/pi-ai';
import { stream, streamSimple } from '@earendil-works/pi-ai/api/openai-completions';
import { Agent, fetch as undiciFetch } from 'undici';

/** Allows slow inference independently of the host's MCP transport limits. */
const dispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
const INFERENCE_TIMEOUT_MS = 30 * 60 * 1000;

/** Captures the ambient global fetch to detect replaced globals. */
const ambientFetch = globalThis.fetch;

/** Honors instrumented or stubbed global fetches; otherwise uses the dedicated dispatcher. */
const inferenceFetch: typeof globalThis.fetch = (input, init) =>
  globalThis.fetch === ambientFetch
    ? (undiciFetch(
        input as Parameters<typeof undiciFetch>[0],
        {
          ...init,
          dispatcher,
        } as Parameters<typeof undiciFetch>[1],
      ) as unknown as ReturnType<typeof globalThis.fetch>)
    : globalThis.fetch(input, init);

/** Applies inference-only transport defaults to generation and compaction. */
type InferenceOptions<T> = T & Required<Pick<StreamOptions, 'fetch' | 'timeoutMs'>>;

export function inferenceOptions<T extends StreamOptions>(options: T): InferenceOptions<T> {
  return {
    ...options,
    fetch: options.fetch ?? inferenceFetch,
    timeoutMs: options.timeoutMs ?? INFERENCE_TIMEOUT_MS,
  };
}

export const inferenceStream: typeof stream = (model, context, options) =>
  stream(model, context, inferenceOptions(options ?? {}));

export const inferenceStreamSimple: typeof streamSimple = (model, context, options) =>
  streamSimple(model, context, inferenceOptions(options ?? {}));
