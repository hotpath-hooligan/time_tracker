import type { JWTVerifyGetKey } from 'jose';
import { authenticate, createSession, deleteSession, upsertUser, verifyGoogleIdToken } from './auth';
import { list, type Env } from './env';
import { HttpError, json, readJson } from './http';
import { deleteAccount, parseChanges, parsePullQuery, pull, push } from './sync';

export interface Deps {
  /** Google's signing keys. Injected so tests can use a local key set. */
  googleKeys: JWTVerifyGetKey;
  now?: () => number;
}

export function createHandler(deps: Deps) {
  const now = deps.now ?? Date.now;

  return async function handle(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const allowed = list(env.ALLOWED_ORIGINS);
    // Requests with no Origin (curl, server-to-server) don't need CORS. Browser requests must be allowed.
    if (origin !== null && !allowed.includes(origin)) return new Response('Origin not allowed', { status: 403 });

    let response: Response;
    if (request.method === 'OPTIONS') {
      response = new Response(null, { status: 204 });
    } else {
      try {
        response = await route(request, env, deps, now());
      } catch (err) {
        if (err instanceof HttpError) {
          response = json({ error: err.message }, err.status);
        } else {
          console.error(err);
          response = json({ error: 'Internal error' }, 500);
        }
      }
    }
    return withCors(response, origin);
  };
}

async function route(request: Request, env: Env, deps: Deps, now: number): Promise<Response> {
  const url = new URL(request.url);
  const key = `${request.method} ${url.pathname}`;

  if (key === 'POST /auth/google') {
    const body = await readJson(request);
    if (typeof body.idToken !== 'string' || body.idToken.length > 8192) throw new HttpError(400, '`idToken` is required');
    const identity = await verifyGoogleIdToken(body.idToken, env, deps.googleKeys, now);
    const user = await upsertUser(env, identity, now);
    const token = await createSession(env, user.id, now);
    return json({ token, user });
  }

  // Local development only: sign in by email without Google (see Env.DEV_SIGN_IN).
  if (key === 'POST /auth/dev' && env.DEV_SIGN_IN === 'true') {
    const body = await readJson(request);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 200) throw new HttpError(400, 'A valid `email` is required');
    // The "dev:" prefix keeps these apart from Google subs, which are numeric.
    const user = await upsertUser(env, { sub: `dev:${email}`, email, name: null }, now);
    const token = await createSession(env, user.id, now);
    return json({ token, user });
  }

  // Everything below needs a session.
  if (!['POST /auth/logout', 'GET /me', 'POST /sync/push', 'GET /sync/pull', 'DELETE /account'].includes(key)) {
    throw new HttpError(404, 'Not found');
  }
  const { user, tokenHash } = await authenticate(request, env, now);

  switch (key) {
    case 'POST /auth/logout':
      await deleteSession(env, tokenHash);
      return new Response(null, { status: 204 });
    case 'GET /me':
      return json({ user });
    case 'POST /sync/push':
      return json(await push(env, user.id, parseChanges(await readJson(request)), now));
    case 'GET /sync/pull': {
      const { since, limit } = parsePullQuery(url);
      return json(await pull(env, user.id, since, limit));
    }
    case 'DELETE /account':
      await deleteAccount(env, user.id);
      return new Response(null, { status: 204 });
  }
  throw new HttpError(404, 'Not found');
}

function withCors(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers);
  headers.set('Vary', 'Origin');
  if (origin !== null) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    headers.set('Access-Control-Max-Age', '86400');
  }
  return new Response(response.body, { status: response.status, headers });
}
