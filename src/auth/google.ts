import { SocialLogin } from '@capgo/capacitor-social-login';

// HLD 6.12 step 1: get a Google ID token. On Android and iOS the plugin uses the native Google
// sign-in. On the web it opens a Google popup that redirects back to this app with the token in
// the URL hash; importing the plugin (above) makes that popup page hand the token to the opener
// and close itself.

/** The Web client ID from Google Cloud Console. The server must list it in GOOGLE_CLIENT_IDS. */
export const GOOGLE_WEB_CLIENT_ID = (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined)?.trim() || null;
const GOOGLE_IOS_CLIENT_ID = (import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID as string | undefined)?.trim() || undefined;

/**
 * True when this page is the sign-in popup returning from Google. The plugin requests the
 * redirect with `state=popup`, and Google echoes it in the hash (or query, for errors). The app
 * must not start here: the hash router would rewrite the URL before the plugin reads the token.
 */
export function isGoogleSignInPopup(): boolean {
  if (typeof window === 'undefined') return false;
  return /(^|[#?&])state=popup(&|$)/.test(window.location.hash) || /(^|[?&])state=popup(&|$)/.test(window.location.search);
}

export class SignInCancelled extends Error {}

let initialized: Promise<void> | null = null;

/** Safe to call more than once. Call when the sign-in screen opens, so the click opens the popup at once. */
export function initGoogle(): Promise<void> {
  if (!GOOGLE_WEB_CLIENT_ID) return Promise.reject(new Error('Google sign-in is not configured'));
  initialized ??= SocialLogin.initialize({
    google: { webClientId: GOOGLE_WEB_CLIENT_ID, iOSClientId: GOOGLE_IOS_CLIENT_ID, iOSServerClientId: GOOGLE_WEB_CLIENT_ID, mode: 'online' },
  }).catch((err: unknown) => {
    initialized = null;
    throw err;
  });
  return initialized;
}

/** Shows Google's account picker and returns the ID token for the server (HLD 6.12 step 2). */
export async function getGoogleIdToken(): Promise<string> {
  await initGoogle();
  let res;
  try {
    res = await SocialLogin.login({ provider: 'google', options: { prompt: 'select_account' } });
  } catch (err) {
    if (isCancel(err)) throw new SignInCancelled('Sign-in cancelled');
    throw err;
  }
  const result = res.result;
  if (result.responseType !== 'online' || !result.idToken) throw new Error('Google did not return an ID token');
  return result.idToken;
}

/** Best effort: forget the Google account on this device, so the next sign-in shows the account picker. */
export async function signOutOfGoogle(): Promise<void> {
  if (!GOOGLE_WEB_CLIENT_ID) return;
  try {
    await initGoogle();
    await SocialLogin.logout({ provider: 'google' });
  } catch {
    // Not signed in to Google through the plugin (for example after a dev sign-in). Nothing to do.
  }
}

function isCancel(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  const text = `${String(e?.code ?? '')} ${String(e?.message ?? '')}`.toLowerCase();
  return /cancel|closed|access_denied/.test(text);
}
