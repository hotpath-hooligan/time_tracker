import type { AuthUser } from '../auth/session';
import type { PullResponse, PushResponse, RemoteChange, SyncApi } from './protocol';

/** The Worker's base URL, set at build time (HLD 6.10). */
export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') ?? 'http://localhost:8787';

/** The server rejected the session token (FR-10.4). */
export class AuthExpiredError extends Error {}

/** The request didn't reach the server (offline, DNS, CORS). Retried later. */
export class NetworkError extends Error {}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, token: string | null, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw new NetworkError(err instanceof Error ? err.message : 'Network request failed');
  }

  if (res.status === 401 && token) throw new AuthExpiredError('Session ended');
  if (!res.ok) {
    let message = `Server error (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // Non-JSON error body; keep the status message.
    }
    throw new ApiError(res.status, message);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  signIn: (idToken: string) => request<{ token: string; user: AuthUser }>('POST', '/auth/google', null, { idToken }),
  /** Local development only; the Worker answers 404 unless it runs with DEV_SIGN_IN (server/src/env.ts). */
  devSignIn: (email: string) =>
    import.meta.env.DEV
      ? request<{ token: string; user: AuthUser }>('POST', '/auth/dev', null, { email })
      : Promise.reject(new Error('Development sign-in is not in production builds')),
  signOut: (token: string) => request<void>('POST', '/auth/logout', token),
  me: (token: string) => request<{ user: AuthUser }>('GET', '/me', token),
  deleteAccount: (token: string) => request<void>('DELETE', '/account', token),
};

/** SyncApi bound to a session token. */
export function syncApi(token: string): SyncApi {
  return {
    push: (changes: RemoteChange[]) => request<PushResponse>('POST', '/sync/push', token, { changes }),
    pull: (since: number, limit: number) => request<PullResponse>('GET', `/sync/pull?since=${since}&limit=${limit}`, token),
  };
}
