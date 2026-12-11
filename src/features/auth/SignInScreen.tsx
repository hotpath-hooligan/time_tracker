import { useEffect, useState, type FormEvent } from 'react';
import { AuthError, signIn, type SignInMethod } from '../../auth/auth';
import { GOOGLE_WEB_CLIENT_ID, initGoogle, SignInCancelled } from '../../auth/google';

/** HLD 6.8 "Sign in": shown until the user signs in (FR-10.1). */
export function SignInScreen() {
  return (
    <main className="screen sign-in">
      <h1>Time Tracker</h1>
      <p className="muted">Plan your day, time your focus, and keep your routine in sync across your devices.</p>
      <SignInForm />
    </main>
  );
}

/** The Google button, plus an email sign-in in development builds only (works with `npm run dev` in server/). */
export function SignInForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [devEmail, setDevEmail] = useState('');

  // Load the plugin before the click, so the popup opens straight from the tap and isn't blocked.
  useEffect(() => {
    if (GOOGLE_WEB_CLIENT_ID) initGoogle().catch((err: unknown) => console.error('Google sign-in setup failed', err));
  }, []);

  async function run(method: SignInMethod) {
    setBusy(true);
    setError(null);
    try {
      await signIn(method);
    } catch (err) {
      if (!(err instanceof SignInCancelled)) {
        setError(err instanceof AuthError ? err.message : 'Sign-in failed. Please try again.');
        if (!(err instanceof AuthError)) console.error(err);
      }
    } finally {
      setBusy(false);
    }
  }

  function submitDev(e: FormEvent) {
    e.preventDefault();
    void run({ kind: 'dev', email: devEmail });
  }

  return (
    <div className="sign-in-form">
      <button className="primary block" disabled={busy || !GOOGLE_WEB_CLIENT_ID} onClick={() => void run({ kind: 'google' })}>
        Sign in with Google
      </button>
      {!GOOGLE_WEB_CLIENT_ID && (
        <p className="muted small">Google sign-in isn't set up in this build (VITE_GOOGLE_WEB_CLIENT_ID).</p>
      )}
      {import.meta.env.DEV && (
        <form className="form dev-sign-in" onSubmit={submitDev}>
          <label>
            Development sign-in (no Google)
            <input
              type="email"
              required
              placeholder="you@example.com"
              value={devEmail}
              onChange={(e) => setDevEmail(e.target.value)}
            />
          </label>
          <button type="submit" disabled={busy}>
            Sign in with email
          </button>
        </form>
      )}
      {busy && <p className="muted" role="status">Signing in…</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
