import { redactActiveHttpUrl } from '@eddo/core-instrumentation';
import { createProjectedParser } from '@eddo/core-shared/validation/projected_parser';
import { obj, opt, str } from '@eddo/core-shared/validation/schema_parser';
import { Hono, type Context, type Env } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';

import type { YoutubeConnectionService } from './connection_service';

const COOKIE = 'eddo_youtube_consent';
const COOKIE_PATH = '/api/youtube/oauth/callback';
const callbackParser = createProjectedParser(
  obj({
    state: str({ minLength: 1, maxLength: 128 }),
    code: opt(str({ minLength: 1, maxLength: 8192 })),
    error: opt(str({ minLength: 1, maxLength: 256 })),
  }),
);

export interface YoutubeRouteOptions {
  service: YoutubeConnectionService;
  authorize(header: string | undefined): Promise<string | null>;
  secureCookies: boolean;
}

interface YoutubeConnectionVariables {
  username: string;
}

interface YoutubeConnectionEnv extends Env {
  Variables: YoutubeConnectionVariables;
}

/** Returns only explicitly public diagnostics; provider errors remain private. */
function routeError(error: Error, c: Context): Response {
  if (
    'youtubeConnectionError' in error &&
    error.youtubeConnectionError === true &&
    'status' in error
  ) {
    const status = error.status;
    if (status === 400 || status === 403 || status === 404 || status === 409 || status === 503) {
      return c.json({ error: error.message }, status);
    }
  }
  return c.json({ error: 'YouTube connection failed. Retry from preferences.' }, 500);
}

/** Applies private response policy to connection and callback endpoints. */
function privateResponses<E extends Env>(app: Hono<E>): void {
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    await next();
  });
  app.onError(routeError);
}

/** Mounts header-authenticated account operations, excluding the public callback. */
export function createYoutubeConnectionRoutes(
  options: YoutubeRouteOptions,
): Hono<YoutubeConnectionEnv> {
  const app = new Hono<YoutubeConnectionEnv>();
  privateResponses(app);
  app.use('*', async (c, next) => {
    const username = await options.authorize(c.req.header('Authorization'));
    if (c.req.query('token') !== undefined || !username) {
      return c.json({ error: 'Authentication required' }, 401);
    }
    c.set('username', username);
    await next();
  });
  app.get('/status', async (c) => c.json(await options.service.status(c.get('username'))));
  app.post('/connect', async (c) => {
    const authUrl = await options.service.connect(c.get('username'));
    const state = new URL(authUrl).searchParams.get('state')!;
    setCookie(c, COOKIE, state, {
      httpOnly: true,
      secure: options.secureCookies,
      sameSite: 'Lax',
      path: COOKIE_PATH,
      maxAge: 600,
    });
    return c.json({ authUrl });
  });
  app.delete('/connection', async (c) => {
    await options.service.disconnect(c.get('username'));
    return c.json({ success: true });
  });
  return app;
}

/** Accepts browser-bound, single-use consent callbacks without an Eddo bearer token. */
export function createYoutubeCallbackRoutes(options: YoutubeRouteOptions): Hono {
  const app = new Hono();
  privateResponses(app);
  app.get('/callback', async (c) => {
    redactActiveHttpUrl(COOKIE_PATH);
    const parsed = callbackParser.safeParse(c.req.query());
    if (!parsed.success)
      return c.text('Invalid callback. Return to preferences and try again.', 400);
    const { state, code, error } = parsed.data;
    const browserState = getCookie(c, COOKIE) ?? '';
    if (state === browserState)
      deleteCookie(c, COOKIE, { path: COOKIE_PATH, secure: options.secureCookies });
    if (error || !code) {
      options.service.cancel(state, browserState);
      return c.text(
        'Google authorization was not completed. Close this tab and return to preferences.',
        400,
      );
    }
    await options.service.finish(state, browserState, code);
    return c.html(
      '<!doctype html><html><head><title>YouTube connected</title></head><body><h1>YouTube history connected</h1><p>Close this tab and return to preferences. Automatic history imports are not enabled yet.</p></body></html>',
    );
  });
  return app;
}
