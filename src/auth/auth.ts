import { create } from 'zustand';
import { cancelTimerAlerts, initTimer } from '../app/timerService';
import { currentDb, deleteUserDb, openUserDb } from '../db/current';
import { linkTasksToGoals } from '../db/linkTasksToGoals';
import { moveTrackingToTasks } from '../db/moveTrackingToTasks';
import { api, ApiError, AuthExpiredError, NetworkError } from '../sync/api';
import { startSync, stopSync, syncNow } from '../sync/service';
import { getGoogleIdToken, SignInCancelled, signOutOfGoogle } from './google';
import { clearSession, loadSession, markSessionExpired, saveSession, type AuthUser, type StoredSession } from './session';

// FR-10. The app shows only the sign-in screen until there is a session (FR-10.1). With a
// session, it opens that account's database (HLD 6.3) and starts the timer and sync.

export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'signedIn'; session: StoredSession };

export const useAuth = create<AuthState>(() => ({ status: 'loading' }));

/** A message for the user: why sign-in, sign-out or delete didn't work. */
export class AuthError extends Error {}

/** Call once at startup. Opens the stored account, if any. Works offline (FR-10.3). */
export async function bootAuth(): Promise<void> {
  const session = await loadSession();
  if (session) await enter(session);
  else useAuth.setState({ status: 'signedOut' });
}

/**
 * FR-10.2. Signs in from the sign-in screen, or again after the session expired (FR-10.4). Signing
 * in again must use the same account: this device holds that account's unsynced changes.
 */
export async function signIn(): Promise<void> {
  let result: { token: string; user: AuthUser };
  try {
    result = await api.signIn(await getGoogleIdToken());
  } catch (err) {
    throw toAuthError(err, 'Sign-in failed');
  }

  const state = useAuth.getState();
  if (state.status === 'signedIn' && state.session.user.id !== result.user.id) {
    void api.signOut(result.token).catch(() => {});
    throw new AuthError(
      `This device has data for ${state.session.user.email}. Sign in with that account, or sign out first to switch accounts.`,
    );
  }
  await enter(await saveSession(result.token, result.user));
}

async function enter(session: StoredSession): Promise<void> {
  const db = openUserDb(session.user.id);
  await moveTrackingToTasks(db);
  await linkTasksToGoals(db);
  initTimer();
  if (!session.expired) {
    startSync({ db, token: session.token, onAuthExpired: () => void expire() });
  }
  useAuth.setState({ status: 'signedIn', session });
}

/** FR-10.4: the server rejected the token. Local data stays usable; sync waits for sign-in. */
async function expire(): Promise<void> {
  await markSessionExpired();
  const state = useAuth.getState();
  if (state.status === 'signedIn') useAuth.setState({ status: 'signedIn', session: { ...state.session, expired: true } });
}

/** Changes that have not reached the server. Tries a sync first, so only what can't upload is counted. */
export async function unsyncedChanges(): Promise<number> {
  const state = useAuth.getState();
  if (state.status === 'signedIn' && !state.session.expired) await syncNow();
  return currentDb().pendingChanges.count();
}

/** FR-10.6: removes the account's data from this device. The caller confirms if changes would be lost. */
export async function signOut(): Promise<void> {
  const state = useAuth.getState();
  if (state.status !== 'signedIn') return;
  const { token, user, expired } = state.session;
  // Ending the server session is best effort: offline, it simply expires later.
  if (!expired) void api.signOut(token).catch(() => {});
  await leave(user.id);
}

/** FR-10.7: deletes the account on the server, then on this device. Needs a connection and a live session. */
export async function deleteAccount(): Promise<void> {
  const state = useAuth.getState();
  if (state.status !== 'signedIn') return;
  await onServer(state.session, api.deleteAccount, 'delete your account');
  await leave(state.session.user.id);
}

/**
 * FR-10.9: clears the account's data on every device. Needs a connection and a live session. This
 * device drops its copy the way the others do, in the sync that follows (HLD 6.11).
 */
export async function clearData(): Promise<void> {
  const state = useAuth.getState();
  if (state.status !== 'signedIn') return;
  await onServer(state.session, api.clearData, 'clear your data');
  await syncNow();
}

/** Makes a request that can't wait for a later sync. `what` completes the messages if it fails. */
async function onServer(session: StoredSession, send: (token: string) => Promise<void>, what: string): Promise<void> {
  const ended = `Your session ended. Sign in again, then ${what}.`;
  if (session.expired) throw new AuthError(ended);
  try {
    await send(session.token);
  } catch (err) {
    if (err instanceof AuthExpiredError) {
      stopSync();
      await expire();
      throw new AuthError(ended);
    }
    throw toAuthError(err, `Could not ${what}`);
  }
}

async function leave(userId: string): Promise<void> {
  // Unmount the screens before the database goes away, so no live query reads a closed database.
  useAuth.setState({ status: 'loading' });
  stopSync();
  await cancelTimerAlerts();
  await clearSession();
  await deleteUserDb(userId);
  await signOutOfGoogle();
  useAuth.setState({ status: 'signedOut' });
}

function toAuthError(err: unknown, fallback: string): Error {
  if (err instanceof AuthError || err instanceof SignInCancelled) return err;
  if (err instanceof NetworkError) return new AuthError("Can't reach the server. Check your connection and try again.");
  if (err instanceof ApiError) return new AuthError(`${fallback}: ${err.message}`);
  console.error(err);
  return new AuthError(err instanceof Error && err.message ? `${fallback}: ${err.message}` : fallback);
}
