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
| `npm run dev` | Dev server at http://localhost:5173 |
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
  platform/     TimerAlerts: web and native implementations, chosen in platform/index.ts
android/        Capacitor Android project
```

## Web deploy (GitHub Pages)

`.github/workflows/deploy-pages.yml` lints, tests, builds, and deploys on every push to `main`. In the repository settings, set **Pages → Source** to **GitHub Actions**. The build uses relative paths and a hash router, so it works at `https://<user>.github.io/<repo>/` with no extra config.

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
