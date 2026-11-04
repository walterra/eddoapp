import type { StreamOptions } from '@earendil-works/pi-ai';
import { stream, streamSimple } from '@earendil-works/pi-ai/api/openai-completions';
import { Agent, fetch } from 'undici';

/** Allows slow inference independently of the host's MCP transport limits. */
const dispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
const INFERENCE_TIMEOUT_MS = 30 * 60 * 1000;

/** Uses matching Undici fetch and dispatcher while preserving request cancellation. */
const inferenceFetch: typeof globalThis.fetch = (input, init) =>
  fetch(
    input as Parameters<typeof fetch>[0],
    {
      ...init,
      dispatcher,
    } as Parameters<typeof fetch>[1],
  ) as unknown as ReturnType<typeof globalThis.fetch>;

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
