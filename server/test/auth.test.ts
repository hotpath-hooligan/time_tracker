import { generateKeyPair } from 'jose';
import { beforeEach, describe, expect, it } from 'vitest';
import { advance, call, googleToken, migrate, ORIGIN, signIn } from './helpers';

beforeEach(migrate);

describe('POST /auth/google', () => {
  it('creates a user and session from a valid ID token', async () => {
    const res = await call('POST', '/auth/google', { body: { idToken: await googleToken() } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; user: { id: string; email: string; name: string } };
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(body.user).toMatchObject({ email: 'ana@example.com', name: 'Ana' });

    const me = await call('GET', '/me', { token: body.token });
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ user: body.user });
  });

  it('identifies the user by sub, so a changed email keeps the same account', async () => {
    const first = (await (await call('POST', '/auth/google', { body: { idToken: await googleToken() } })).json()) as {
      user: { id: string };
    };
    const res = await call('POST', '/auth/google', {
      body: { idToken: await googleToken({ email: 'ana.new@example.com' }) },
    });
    const second = (await res.json()) as { user: { id: string; email: string } };
    expect(second.user.id).toBe(first.user.id);
    expect(second.user.email).toBe('ana.new@example.com');
  });

  it.each([
    ['wrong audience', { aud: 'someone-elses-client' }],
    ['wrong issuer', { iss: 'https://evil.example.com' }],
    ['expired', { expiresInSec: -60 }],
  ])('rejects a token with %s', async (_, opts) => {
    const res = await call('POST', '/auth/google', { body: { idToken: await googleToken(opts) } });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid Google ID token' });
  });

  it('rejects a token signed by a different key', async () => {
    const { privateKey } = await generateKeyPair('RS256');
    const res = await call('POST', '/auth/google', { body: { idToken: await googleToken({ key: privateKey }) } });
    expect(res.status).toBe(401);
  });

  it('rejects a missing or malformed body', async () => {
    expect((await call('POST', '/auth/google', { body: {} })).status).toBe(400);
    expect((await call('POST', '/auth/google', { body: { idToken: 'not-a-jwt' } })).status).toBe(401);
  });
});

describe('sessions', () => {
  it('requires a valid Bearer token', async () => {
    expect((await call('GET', '/me')).status).toBe(401);
    expect((await call('GET', '/me', { token: 'x'.repeat(43) })).status).toBe(401);
  });

  it('ends the session on logout', async () => {
    const token = await signIn();
    expect((await call('POST', '/auth/logout', { token })).status).toBe(204);
    expect((await call('GET', '/me', { token })).status).toBe(401);
  });

  it('expires after 90 days without use, and use extends it', async () => {
    const token = await signIn();
    advance(80 * 86_400_000);
    expect((await call('GET', '/me', { token })).status).toBe(200); // extends to day 170
    advance(80 * 86_400_000);
    expect((await call('GET', '/me', { token })).status).toBe(200);
    advance(91 * 86_400_000);
    expect((await call('GET', '/me', { token })).status).toBe(401);
  });
});

describe('CORS', () => {
  it('answers preflight for allowed origins', async () => {
    const res = await call('OPTIONS', '/sync/push');
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(res.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
  });

  it('rejects other origins', async () => {
    const res = await call('POST', '/auth/google', { origin: 'https://evil.example.com', body: { idToken: 'x' } });
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('allows the Capacitor Android origin', async () => {
    const res = await call('OPTIONS', '/me', { origin: 'https://localhost' });
    expect(res.status).toBe(204);
  });
});

it('returns 404 for unknown routes', async () => {
  const token = await signIn();
  expect((await call('GET', '/nope', { token })).status).toBe(404);
});
