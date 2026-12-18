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
extension/      browser extension: time on sites, for the app open in the same browser
```

## Running locally with sign-in and sync

The app needs an account (FR-10.1), so run the server too. In two terminals:

```sh
cd server && npm install && npm run migrate:local && npm run dev   # Worker at http://localhost:8787
npm run dev                                                        # app at http://localhost:5173
```

Sign-in uses Google only, so set up a Web client ID first (see [Google sign-in setup](#google-sign-in-setup)) and put it in `VITE_GOOGLE_WEB_CLIENT_ID`.

To try sync between two "devices" in one browser, open http://localhost:5173 and http://127.0.0.1:5173 (each origin has its own local database). Add `http://127.0.0.1:5173` to the Web client's authorized JavaScript origins and redirect URIs in Google Cloud Console, and allow both origins on the Worker for that run:

```sh
cd server && npx wrangler dev --var "ALLOWED_ORIGINS:http://localhost:5173,http://127.0.0.1:5173"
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

### Releases and updates (Obtainium)

`.github/workflows/android-release.yml` builds a signed release APK on every push to `main` that changes the app (not `server/`, `docs/` or Markdown), and publishes it as a GitHub release tagged `v1.1.<run number>` (the minor version is set in the workflow and in `android/app/build.gradle`). The run number is also the `versionCode`, so each release installs over the previous one. To update the phone automatically, install [Obtainium](https://github.com/ImranR98/Obtainium) and add the repository URL as an app.

Signing uses a release key, not the debug key. It needs two repository secrets (**Secrets and variables → Actions → Secrets**):

- `ANDROID_KEYSTORE_BASE64`: the keystore file, base64-encoded (`base64 -w0 release.jks`)
- `ANDROID_KEYSTORE_PASSWORD`: its password (the key uses the same password; alias `timetracker`)

For a signed release build on your own machine, create `android/keystore.properties` (git-ignored) with `storeFile`, `storePassword`, `keyAlias` and `keyPassword`, then run `./gradlew assembleRelease` in `android/`. **Back up the keystore and its password.** Android only installs an update signed with the same key, so if the key is lost, every phone has to uninstall the app and reinstall it.

The release key has its own SHA-1, so Google sign-in needs a second Android OAuth client with it (see [Google sign-in setup](#google-sign-in-setup)).

## iOS

Not added yet. On a Mac: `npm install @capacitor/ios && npx cap add ios && npx cap open ios`.

## Browser extension

`extension/` records which site is in front of you on a computer (the focused tab, until 2 minutes without input, even with a video playing), and when the computer is locked. It keeps this in the browser for 120 days and only gives it to the app's own page (`https://hotpath-hooligan.github.io/time_tracker/` and the local dev and preview servers), through `src/platform/browserUse.ts`. With it installed, the web app shows time on sites on the Unknown time screen and in Stats; there's no setting (FR-15). The page can also ask for pages opened, from the browser's history, which goes back before the extension was added.

There's no build step. To install it in Chrome (or Edge, Brave): open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `extension/` folder. After pulling changes, click its reload button there, then reload the app's page. Chrome on Android doesn't run extensions; the phone's own app tracking covers it.

The same folder works in Firefox. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on**, then choose `extension/manifest.json`. It stays until Firefox restarts. To keep it, it has to be signed by Mozilla, which is free: upload it to addons.mozilla.org as unlisted (self-distributed) and install the signed `.xpi` it gives back.

## Browser limitation

In the browser, timer alerts only fire while the page is open and the screen is on (the app keeps the screen awake during a timer). Recorded focus time is always correct, because it is computed from timestamps. Use the Android or iOS app for alerts with the screen off.
