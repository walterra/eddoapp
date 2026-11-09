import { afterEach, describe, expect, it, vi } from 'vitest';

import { redactActiveHttpUrl } from './http_privacy';

const mocks = vi.hoisted(() => ({ getActiveSpan: vi.fn() }));
vi.mock('@opentelemetry/api', () => ({ trace: { getActiveSpan: mocks.getActiveSpan } }));
afterEach(() => vi.resetAllMocks());

describe('HTTP callback privacy', () => {
  it('overwrites modern and legacy URL attributes with the public route path', () => {
    const setAttributes = vi.fn();
    mocks.getActiveSpan.mockReturnValue({ setAttributes });
    redactActiveHttpUrl('/api/youtube/oauth/callback');
    expect(setAttributes).toHaveBeenCalledWith({
      'url.full': '/api/youtube/oauth/callback',
      'url.path': '/api/youtube/oauth/callback',
      'url.query': '',
      'http.url': '/api/youtube/oauth/callback',
      'http.target': '/api/youtube/oauth/callback',
    });
  });

  it('works when telemetry is disabled', () => {
    mocks.getActiveSpan.mockReturnValue(undefined);
    expect(() => redactActiveHttpUrl('/callback')).not.toThrow();
  });
});
