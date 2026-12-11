# Time Tracker

Time blocking with a Pomodoro timer and hour-based goals. One React web app, shipped as a PWA (browser) and as Android/iOS apps through Capacitor.

Requirements and design: [docs/requirements-hld.md](docs/requirements-hld.md).

## Requirements

- Node 24 or later (Capacitor 9 requires it)
- For Android builds: Android Studio (SDK) and JDK 21
- For iOS builds: a Mac with Xcode, and an Apple Developer account to run on a device

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server at http://localhost:5173 (needs the local server for sign-in, see below) |
| `npm test` | Unit tests (Vitest) |
| `npm run lint` | Lint (oxlint) |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production web build into `dist/` |
| `npm run preview` | Serve `dist/` locally, including the service worker |
| `npm run cap:sync` | Build, then copy the web build and plugins into `android/` (and `ios/`) |

The service worker only runs in production builds, so test offline behaviour with `npm run build && npm run preview`.

## Project layout

```
src/
  app/          routing, layout, PWA registration
  features/     one folder per screen
  domain/       pure logic (time maths, goal stats); no React, Dexie, or Capacitor
  db/           Dexie schema and repositories; all writes go through here
  auth/         sign-in, session storage, Google plugin wrapper
  sync/         sync engine, background sync service, API client
  platform/     TimerAlerts: web and native implementations, chosen in platform/index.ts
server/         Cloudflare Worker + D1: Google sign-in, sessions, sync API
android/        Capacitor Android project
```

## Running locally with sign-in and sync

The app needs an account (FR-10.1), so run the server too. In two terminals:

```sh
cd server && npm install && npm run migrate:local && npm run dev   # Worker at http://localhost:8787
npm run dev                                                        # app at http://localhost:5173
```

The dev build shows a **Development sign-in** field under the Google button. It signs in by email without Google, so you can try sign-in and sync with no Google setup. It works only against `npm run dev` in `server/` (which sets `DEV_SIGN_IN`). Production builds don't include the field, and a deployed Worker answers `404`.

To try sync between two "devices" in one browser, open http://localhost:5173 and http://127.0.0.1:5173 (each origin has its own local database), and allow both origins for that run:

```sh
cd server && npx wrangler dev --var DEV_SIGN_IN:true --var "ALLOWED_ORIGINS:http://localhost:5173,http://127.0.0.1:5173"
npm run dev -- --host 127.0.0.1
```

Server tests: `cd server && npm test`.

## Google sign-in setup

In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an OAuth consent screen (scopes `openid`, `email`, `profile`), then:

1. A **Web application** client ID with:
   - Authorized JavaScript origins: `http://localhost:5173` and `https://<user>.github.io`
   - Authorized redirect URIs: `http://localhost:5173/` and `https://<user>.github.io/<repo>/` (the web sign-in popup returns to the app's own URL)
2. An **Android** client ID for package `com.earykap.timetracker` with the SHA-1 of each signing key (`cd android && ./gradlew signingReport` shows the debug one).

Then:

- App: put `VITE_GOOGLE_WEB_CLIENT_ID=<web client id>` in `.env.local` (git-ignored). Android uses the same web client ID.
- Server: set `GOOGLE_CLIENT_IDS` in `server/wrangler.jsonc` to the web client ID (add the iOS one later, comma-separated).

## Server deploy (Cloudflare)

```sh
cd server
npx wrangler login
npx wrangler d1 create time-tracker   # copy the printed database_id into wrangler.jsonc
npm run migrate:remote
npm run deploy                        # prints the https://time-tracker-api.<account>.workers.dev URL
```

Add the GitHub Pages origin (`https://<user>.github.io`) to `ALLOWED_ORIGINS` in `wrangler.jsonc` before deploying.

## Web deploy (GitHub Pages)

`.github/workflows/deploy-pages.yml` lints, tests, builds, and deploys on every push to `main`. In the repository settings, set **Pages → Source** to **GitHub Actions**, and add two repository variables (**Secrets and variables → Actions → Variables**): `VITE_API_URL` (the Worker URL) and `VITE_GOOGLE_WEB_CLIENT_ID`. Without `VITE_API_URL` the build points at `http://localhost:8787`. The build uses relative paths and a hash router, so it works at `https://<user>.github.io/<repo>/` with no extra config.

## Android

```sh
npm run cap:sync
npx cap open android    # opens Android Studio; run on a device from there
```

On the phone, allow notifications and **Alarms & reminders** (exact alarms) when asked. Without exact alarms, timer alerts can be minutes late when the screen is off. On Xiaomi, Oppo, Vivo, and some Samsung phones, also turn off battery optimisation for the app.

## iOS

Not added yet. On a Mac: `npm install @capacitor/ios && npx cap add ios && npx cap open ios`.

## Browser limitation

In the browser, timer alerts only fire while the page is open and the screen is on (the app keeps the screen awake during a timer). Recorded focus time is always correct, because it is computed from timestamps. Use the Android or iOS app for alerts with the screen off.
