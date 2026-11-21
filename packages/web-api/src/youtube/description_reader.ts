import { parseDescriptionCapture, type YoutubeDescriptionCapture } from './description_enrichment';
import { YoutubeImportError } from './import_types';

export class YoutubeReaderError extends YoutubeImportError {
  constructor(readonly status: number) {
    super(`Jina Reader returned HTTP ${status}; provider response withheld`);
  }
}

/** Expands only publisher metadata; never clicks transcripts or forwards Google credentials. */
const DESCRIPTION_SCRIPT =
  "waitForSelector('ytd-watch-metadata #description-inline-expander').then(el => { const button = el.querySelector('#expand'); if (button) button.click(); el.querySelector('#snippet')?.remove(); el.querySelectorAll('#expand, #collapse').forEach(node => node.remove()); el.querySelectorAll('a[href]').forEach(a => { try { const u = new URL(a.href); if (u.hostname === 'www.youtube.com' && u.pathname === '/redirect') { const target = new URL(u.searchParams.get('q')); if (['https:', 'http:'].includes(target.protocol)) a.href = target.href; } if (u.hostname === 'www.youtube.com' && u.pathname === '/watch') { u.searchParams.delete('pp'); a.href = u.href; } } catch {} }); })";

/** Reads at most 500 KB, cancelling transport immediately on oversized output. */
async function responseBody(response: Response): Promise<string> {
  if (!response.body) throw new YoutubeImportError('Jina response is empty');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 500_000) throw new YoutubeImportError('Jina response exceeds size limit');
      chunks.push(next.value);
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Fetches a bounded publisher description and chapters with a fixed extraction recipe. */
export async function readYoutubeDescription(
  videoId: string,
  apiKey: string,
): Promise<YoutubeDescriptionCapture> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId) || !apiKey)
    throw new YoutubeImportError('Valid video ID and Jina key are required');
  const body = new FormData();
  body.set('url', `https://www.youtube.com/watch?v=${videoId}`);
  body.set('injectPageScript', DESCRIPTION_SCRIPT);
  const response = await fetch('https://r.jina.ai/', {
    method: 'POST',
    redirect: 'error',
    body,
    signal: AbortSignal.timeout(55_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'X-Engine': 'browser',
      'X-Respond-With': 'markdown',
      'X-Target-Selector': 'ytd-watch-metadata #description-inline-expander',
      'X-Remove-Selector':
        'ytd-video-description-transcript-section-renderer, ytd-transcript-renderer, ytd-comments, #related',
      'X-Retain-Images': 'none',
      'X-Timeout': '30',
      'X-Token-Budget': '4000',
      'X-Max-Tokens': '2000',
    },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new YoutubeReaderError(response.status);
  }
  const parsed: unknown = JSON.parse(await responseBody(response));
  return parseDescriptionCapture(parsed, videoId, new Date().toISOString());
}
