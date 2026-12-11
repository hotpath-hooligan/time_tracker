export interface Env {
  DB: D1Database;
  /** Comma-separated origins allowed to call the API (HLD 6.12). */
  ALLOWED_ORIGINS: string;
  /** Comma-separated Google OAuth client IDs accepted as the ID token audience. */
  GOOGLE_CLIENT_IDS: string;
  /**
   * "true" enables POST /auth/dev, which signs in by email with no Google check. Only the local
   * `npm run dev` script sets it (`--var DEV_SIGN_IN:true`); it must never be set on a deployed Worker.
   */
  DEV_SIGN_IN?: string;
}

export const list = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
