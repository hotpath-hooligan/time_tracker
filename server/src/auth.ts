import { jwtVerify, type JWTVerifyGetKey } from 'jose';
import { list, type Env } from './env';
import { HttpError } from './http';

export const GOOGLE_ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
export const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

const SESSION_DAYS = 90;
const DAY_MS = 86_400_000;
/** Only write last_used_at/expires_at once a day, to keep D1 writes low (NFR-11). */
const TOUCH_INTERVAL_MS = DAY_MS;

export interface User {
  id: string;
  email: string;
  name: string | null;
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string | null;
}

/** HLD 6.12 step 3: signature, issuer, audience, expiry. Throws 401 on any failure. */
export async function verifyGoogleIdToken(
  idToken: string,
  env: Env,
  keys: JWTVerifyGetKey,
  now: number,
): Promise<GoogleIdentity> {
  const audience = list(env.GOOGLE_CLIENT_IDS);
  if (audience.length === 0) throw new HttpError(500, 'Server has no Google client IDs configured');
  try {
    const { payload } = await jwtVerify(idToken, keys, { issuer: GOOGLE_ISSUERS, audience, currentDate: new Date(now) });
    if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('missing sub');
    if (typeof payload.email !== 'string' || !payload.email) throw new Error('missing email');
    return { sub: payload.sub, email: payload.email, name: typeof payload.name === 'string' ? payload.name : null };
  } catch {
    // Don't echo jose's message: it can reveal which check failed to a caller probing tokens.
    throw new HttpError(401, 'Invalid Google ID token');
  }
}

/** Creates the user on first sign-in; keeps email and name current. Identified by `sub` (6.12 step 4). */
export async function upsertUser(env: Env, identity: GoogleIdentity, now: number): Promise<User> {
  const row = await env.DB.prepare(
    `INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name
     RETURNING id, email, name`,
  )
    .bind(crypto.randomUUID(), identity.sub, identity.email, identity.name, now)
    .first<User>();
  if (!row) throw new Error('User upsert returned no row');
  return row;
}

export async function createSession(env: Env, userId: string, now: number): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = base64url(bytes);
  await env.DB.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_used_at) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(await sha256Hex(token), userId, now, now + SESSION_DAYS * DAY_MS, now)
    .run();
  return token;
}

/** Resolves the Bearer token to a user, extending the session on use. Throws 401 if missing or expired. */
export async function authenticate(request: Request, env: Env, now: number): Promise<{ user: User; tokenHash: string }> {
  const header = request.headers.get('Authorization') ?? '';
  const match = /^Bearer ([A-Za-z0-9_-]{20,})$/.exec(header);
  if (!match) throw new HttpError(401, 'Sign in required');

  const tokenHash = await sha256Hex(match[1]);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, s.expires_at, s.last_used_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
  )
    .bind(tokenHash)
    .first<User & { expires_at: number; last_used_at: number }>();

  if (!row) throw new HttpError(401, 'Session ended');
  if (row.expires_at <= now) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    throw new HttpError(401, 'Session ended');
  }
  if (now - row.last_used_at >= TOUCH_INTERVAL_MS) {
    await env.DB.prepare('UPDATE sessions SET last_used_at = ?, expires_at = ? WHERE token_hash = ?')
      .bind(now, now + SESSION_DAYS * DAY_MS, tokenHash)
      .run();
  }
  return { user: { id: row.id, email: row.email, name: row.name }, tokenHash };
}

export async function deleteSession(env: Env, tokenHash: string): Promise<void> {
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
