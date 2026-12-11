import Dexie, { type EntityTable } from 'dexie';

// HLD 6.12 step 6: the session token and profile live in their own database, separate from the
// per-account data, so the app knows which account database to open before opening it.

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
}

export interface StoredSession {
  key: 'session';
  token: string;
  user: AuthUser;
  /** Set when the server rejects the token (FR-10.4). Local data stays usable; sync waits for sign-in. */
  expired: boolean;
}

class AuthDB extends Dexie {
  session!: EntityTable<StoredSession, 'key'>;
  constructor() {
    super('time-tracker-auth');
    this.version(1).stores({ session: 'key' });
  }
}

const authDb = new AuthDB();

export const loadSession = () => authDb.session.get('session');

export async function saveSession(token: string, user: AuthUser): Promise<StoredSession> {
  const session: StoredSession = { key: 'session', token, user, expired: false };
  await authDb.session.put(session);
  return session;
}

export async function markSessionExpired(): Promise<void> {
  await authDb.session.update('session', { expired: true });
}

export const clearSession = () => authDb.session.delete('session');
