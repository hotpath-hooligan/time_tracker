import { env } from 'cloudflare:workers';
import { applyD1Migrations, reset } from 'cloudflare:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { createHandler } from '../src/app';
import type { Env } from '../src/env';

export const CLIENT_ID = 'test-web-client.apps.googleusercontent.com';
export const ORIGIN = 'http://localhost:5173';

// A local RSA key stands in for Google's signing key.
const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
const jwk: JWK = { ...(await exportJWK(publicKey)), kid: 'test-key', alg: 'RS256', use: 'sig' };
export const googleKeys = createLocalJWKSet({ keys: [jwk] });

export const testEnv = (): Env => ({
  ...(env as unknown as Env),
  ALLOWED_ORIGINS: `${ORIGIN},https://localhost`,
  GOOGLE_CLIENT_IDS: CLIENT_ID,
});

let clock = Date.UTC(2026, 11, 11, 12, 0, 0);
export const now = () => clock;
export const advance = (ms: number) => (clock += ms);

const handle = createHandler({ googleKeys, now });

/** Run before each test: storage is shared across tests in a file, so wipe it and re-apply migrations. */
export async function migrate() {
  await reset();
  await applyD1Migrations(testEnv().DB, env.TEST_MIGRATIONS);
}

export interface TokenOptions {
  sub?: string;
  email?: string;
  aud?: string;
  iss?: string;
  expiresInSec?: number;
  key?: CryptoKey;
}

export async function googleToken(opts: TokenOptions = {}): Promise<string> {
  const iat = Math.floor(clock / 1000);
  return new SignJWT({ email: opts.email ?? 'ana@example.com', email_verified: true, name: 'Ana' })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setSubject(opts.sub ?? 'google-sub-ana')
    .setIssuer(opts.iss ?? 'https://accounts.google.com')
    .setAudience(opts.aud ?? CLIENT_ID)
    .setIssuedAt(iat)
    .setExpirationTime(iat + (opts.expiresInSec ?? 3600))
    .sign(opts.key ?? privateKey);
}

export async function call(
  method: string,
  path: string,
  init: { token?: string; body?: unknown; origin?: string | null; env?: Partial<Env> } = {},
): Promise<Response> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const origin = init.origin === undefined ? ORIGIN : init.origin;
  if (origin) headers.set('Origin', origin);
  if (init.token) headers.set('Authorization', `Bearer ${init.token}`);
  const request = new Request(`https://api.test${path}`, {
    method,
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  return handle(request, { ...testEnv(), ...init.env });
}

/** Signs in a Google user and returns the session token. */
export async function signIn(sub = 'google-sub-ana', email = 'ana@example.com'): Promise<string> {
  const res = await call('POST', '/auth/google', { body: { idToken: await googleToken({ sub, email }) } });
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { token: string }).token;
}
