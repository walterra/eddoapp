// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Agent, getGlobalDispatcher, setGlobalDispatcher } from 'undici';
import { describe, expect, it } from 'vitest';
import { inferenceOptions } from './inference_transport.js';

describe('inference transport', () => {
  it('sets a thirty-minute SDK timeout and preserves explicit overrides and cancellation', () => {
    const controller = new AbortController();
    const defaults = inferenceOptions({ signal: controller.signal });
    expect(defaults).toMatchObject({ timeoutMs: 1_800_000, signal: controller.signal });
    const fetch = globalThis.fetch;
    expect(inferenceOptions({ fetch, timeoutMs: 42 })).toMatchObject({ fetch, timeoutMs: 42 });
  });

  it('waits for delayed headers independently of the process-wide dispatcher', async () => {
    const previous = getGlobalDispatcher();
    const limited = new Agent({ headersTimeout: 1, bodyTimeout: 1 });
    const server = createServer((_request, response) => {
      setTimeout(() => response.end('inference ready'), 100);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    setGlobalDispatcher(limited);
    try {
      const address = server.address() as AddressInfo;
      const options = inferenceOptions({});
      const response = await options.fetch!(`http://127.0.0.1:${address.port}`);
      expect(await response.text()).toBe('inference ready');
      const controller = new AbortController();
      controller.abort();
      await expect(
        options.fetch!(`http://127.0.0.1:${address.port}`, {
          signal: controller.signal,
        }),
      ).rejects.toThrow();
    } finally {
      setGlobalDispatcher(previous);
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await limited.close();
    }
  });
});
