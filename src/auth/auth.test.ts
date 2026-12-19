import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { userDbName } from '../db/schema';

// The network, sync loop, timer and Google plugin are replaced; the databases are real (fake-indexeddb).
const apiMock = vi.hoisted(() => ({
  signIn: vi.fn(),
  signOut: vi.fn(),
  me: vi.fn(),
  clearData: vi.fn(),
  deleteAccount: vi.fn(),
}));
vi.mock('../sync/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sync/api')>()),
  api: apiMock,
}));
const syncMock = vi.hoisted(() => ({ startSync: vi.fn(), stopSync: vi.fn(), syncNow: vi.fn(async () => {}) }));
vi.mock('../sync/service', () => syncMock);
const timerMock = vi.hoisted(() => ({ initTimer: vi.fn(), cancelTimerAlerts: vi.fn(async () => {}) }));
vi.mock('../app/timerService', () => timerMock);
vi.mock('./google', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./google')>()),
  getGoogleIdToken: vi.fn(async () => 'google-id-token'),
  signOutOfGoogle: vi.fn(async () => {}),
}));

const { AuthError, bootAuth, clearData, deleteAccount, signIn, signOut, unsyncedChanges, useAuth } = await import('./auth');
const { currentDb, hasCurrentDb } = await import('../db/current');
const { repos } = await import('../db/repositories');
const { loadSession } = await import('./session');
const { ApiError, AuthExpiredError, NetworkError } = await import('../sync/api');

const ana = { id: 'user-ana', email: 'ana@example.com', name: 'Ana' };
const bo = { id: 'user-bo', email: 'bo@example.com', name: null };

/** What the sync service was told to call when the server rejects the token. */
const lastOnAuthExpired = () => (syncMock.startSync.mock.lastCall![0] as { onAuthExpired: () => void }).onAuthExpired;

const signedInSession = () => {
  const s = useAuth.getState();
  if (s.status !== 'signedIn') throw new Error(`expected signedIn, got ${s.status}`);
  return s.session;
};

beforeEach(async () => {
  await signOut(); // no-op unless a previous test left an account open
  useAuth.setState({ status: 'loading' });
  vi.clearAllMocks();
  apiMock.signOut.mockResolvedValue(undefined);
  apiMock.signIn.mockResolvedValue({ token: 'token-ana', user: ana });
});

describe('auth', () => {
  it('shows the sign-in screen when no account is stored (FR-10.1)', async () => {
    await bootAuth();
    expect(useAuth.getState().status).toBe('signedOut');
    expect(hasCurrentDb()).toBe(false);
  });

  it('signs in, opens the account database, and starts sync', async () => {
    await bootAuth();
    await signIn();

    expect(apiMock.signIn).toHaveBeenCalledWith('google-id-token');
    expect(signedInSession()).toMatchObject({ token: 'token-ana', user: ana, expired: false });
    expect(currentDb().name).toBe(userDbName(ana.id));
    expect(syncMock.startSync).toHaveBeenCalledWith(expect.objectContaining({ token: 'token-ana' }));
    expect(timerMock.initTimer).toHaveBeenCalled();
    expect(await loadSession()).toMatchObject({ token: 'token-ana', user: ana });
  });

  it('opens the stored account at startup without the network (FR-10.3)', async () => {
    await signIn();
    useAuth.setState({ status: 'loading' });
    vi.clearAllMocks();

    await bootAuth();

    expect(signedInSession().user).toEqual(ana);
    expect(apiMock.me).not.toHaveBeenCalled();
    expect(apiMock.signIn).not.toHaveBeenCalled();
    expect(syncMock.startSync).toHaveBeenCalledTimes(1);
  });

  it('reports a network failure on sign-in in plain words', async () => {
    apiMock.signIn.mockRejectedValue(new NetworkError('Failed to fetch'));
    await expect(signIn()).rejects.toThrow("Can't reach the server");
    expect(useAuth.getState().status).toBe('loading');
    expect(hasCurrentDb()).toBe(false);
  });

  describe('when the session expires (FR-10.4)', () => {
    beforeEach(async () => {
      await signIn();
      await repos.labels.create('learn_french', '#4f46e5');
      lastOnAuthExpired()();
      await vi.waitFor(() => expect(signedInSession().expired).toBe(true));
    });

    it('keeps local data usable and remembers the expiry across restarts', async () => {
      expect((await repos.labels.list()).map((l) => l.name)).toEqual(['learn_french']);
      expect((await loadSession())?.expired).toBe(true);

      syncMock.startSync.mockClear();
      useAuth.setState({ status: 'loading' });
      await bootAuth();
      expect(signedInSession().expired).toBe(true);
      expect(syncMock.startSync).not.toHaveBeenCalled();
    });

    it('signing in again with the same account resumes sync', async () => {
      apiMock.signIn.mockResolvedValue({ token: 'token-ana-2', user: ana });
      syncMock.startSync.mockClear();

      await signIn();

      expect(signedInSession()).toMatchObject({ token: 'token-ana-2', expired: false });
      expect(syncMock.startSync).toHaveBeenCalledWith(expect.objectContaining({ token: 'token-ana-2' }));
      expect((await repos.labels.list()).map((l) => l.name)).toEqual(['learn_french']);
    });

    it('refuses a different account, ending its new server session, and keeps local data', async () => {
      apiMock.signIn.mockResolvedValue({ token: 'token-bo', user: bo });

      await expect(signIn()).rejects.toThrow(/This device has data for ana@example.com/);

      expect(apiMock.signOut).toHaveBeenCalledWith('token-bo');
      expect(signedInSession()).toMatchObject({ user: ana, expired: true });
      expect(currentDb().name).toBe(userDbName(ana.id));
      expect((await repos.labels.list()).map((l) => l.name)).toEqual(['learn_french']);
    });

    it('asks to sign in again before deleting the account', async () => {
      await expect(deleteAccount()).rejects.toThrow(/Sign in again/);
      expect(apiMock.deleteAccount).not.toHaveBeenCalled();
    });
  });

  describe('sign out (FR-10.6)', () => {
    it('counts changes that have not uploaded, after trying to sync', async () => {
      await signIn();
      await repos.labels.create('learn_french', '#4f46e5');

      expect(await unsyncedChanges()).toBe(1);
      expect(syncMock.syncNow).toHaveBeenCalled();
    });

    it('removes the account data and session from the device', async () => {
      await signIn();
      await repos.labels.create('learn_french', '#4f46e5');

      await signOut();

      expect(useAuth.getState().status).toBe('signedOut');
      expect(apiMock.signOut).toHaveBeenCalledWith('token-ana');
      expect(syncMock.stopSync).toHaveBeenCalled();
      expect(timerMock.cancelTimerAlerts).toHaveBeenCalled();
      expect(hasCurrentDb()).toBe(false);
      expect(await Dexie.exists(userDbName(ana.id))).toBe(false);
      expect(await loadSession()).toBeUndefined();
    });

    it('still signs out when the server cannot be reached', async () => {
      await signIn();
      apiMock.signOut.mockRejectedValue(new NetworkError('offline'));

      await signOut();

      expect(useAuth.getState().status).toBe('signedOut');
      expect(await Dexie.exists(userDbName(ana.id))).toBe(false);
    });

    it('then a different account sees only its own data (FR-10.8)', async () => {
      await signIn();
      await repos.labels.create('learn_french', '#4f46e5');
      await signOut();

      apiMock.signIn.mockResolvedValue({ token: 'token-bo', user: bo });
      await signIn();

      expect(currentDb().name).toBe(userDbName(bo.id));
      expect(await repos.labels.list()).toEqual([]);
    });
  });

  describe('clear data (FR-10.9)', () => {
    it('clears on the server, then syncs so this device drops its copy', async () => {
      await signIn();
      apiMock.clearData.mockResolvedValue(undefined);

      await clearData();

      expect(apiMock.clearData).toHaveBeenCalledWith('token-ana');
      expect(syncMock.syncNow).toHaveBeenCalledTimes(1);
      expect(signedInSession().user).toEqual(ana);
    });

    it('keeps everything when the server cannot be reached', async () => {
      await signIn();
      await repos.labels.create('learn_french', '#4f46e5');
      apiMock.clearData.mockRejectedValue(new NetworkError('offline'));

      await expect(clearData()).rejects.toThrow("Can't reach the server");

      expect(syncMock.syncNow).not.toHaveBeenCalled();
      expect((await repos.labels.list()).map((l) => l.name)).toEqual(['learn_french']);
    });

    it('asks to sign in again when the session has ended', async () => {
      await signIn();
      apiMock.clearData.mockRejectedValue(new AuthExpiredError('Session ended'));
      await expect(clearData()).rejects.toThrow('Sign in again, then clear your data.');
      expect(signedInSession().expired).toBe(true);

      apiMock.clearData.mockClear();
      await expect(clearData()).rejects.toThrow(/Sign in again/);
      expect(apiMock.clearData).not.toHaveBeenCalled();
    });
  });

  describe('delete account (FR-10.7)', () => {
    it('deletes on the server, then removes the local data', async () => {
      await signIn();
      apiMock.deleteAccount.mockResolvedValue(undefined);

      await deleteAccount();

      expect(apiMock.deleteAccount).toHaveBeenCalledWith('token-ana');
      expect(useAuth.getState().status).toBe('signedOut');
      expect(await Dexie.exists(userDbName(ana.id))).toBe(false);
    });

    it('keeps everything when the server cannot be reached', async () => {
      await signIn();
      await repos.labels.create('learn_french', '#4f46e5');
      apiMock.deleteAccount.mockRejectedValue(new NetworkError('offline'));

      await expect(deleteAccount()).rejects.toBeInstanceOf(AuthError);

      expect(signedInSession().user).toEqual(ana);
      expect((await repos.labels.list()).map((l) => l.name)).toEqual(['learn_french']);
    });

    it('marks the session expired when the server rejects it', async () => {
      await signIn();
      apiMock.deleteAccount.mockRejectedValue(new AuthExpiredError('Session ended'));

      await expect(deleteAccount()).rejects.toThrow(/Sign in again/);

      expect(signedInSession().expired).toBe(true);
      expect(syncMock.stopSync).toHaveBeenCalled();
    });

    it('shows the server error message', async () => {
      await signIn();
      apiMock.deleteAccount.mockRejectedValue(new ApiError(500, 'Internal error'));
      await expect(deleteAccount()).rejects.toThrow('Could not delete your account: Internal error');
    });
  });
});
