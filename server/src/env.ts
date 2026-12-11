export interface Env {
  DB: D1Database;
  /** Comma-separated origins allowed to call the API (HLD 6.12). */
  ALLOWED_ORIGINS: string;
  /** Comma-separated Google OAuth client IDs accepted as the ID token audience. */
  GOOGLE_CLIENT_IDS: string;
}

export const list = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
