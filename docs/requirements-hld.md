# Time Tracker: Requirements and High-Level Design

Status: Draft v0.3
Date: 2026-12-10

## 1. Overview

A time-blocking app, similar to TimeTune, with a built-in Pomodoro timer. The user defines a daily routine of time blocks, applies it to days, and tracks progress on each task only by running a Pomodoro timer on it. Goals set a target number of focus hours per label, and a Statistics screen shows whether the user is ahead or behind.

The app is one React web codebase shipped two ways:

- **Web (PWA):** runs in any modern browser, installable, works offline. Hosted on GitHub Pages.
- **Android and iOS (Capacitor):** the same web code wrapped as native apps, so the Pomodoro alert can ring with the screen off.

### Why mobile needs Capacitor

The main use case is: start a 25-minute focus session, lock the phone, do the task, and have the phone ring when the session ends. Browsers pause JavaScript when the screen is off or the app is in the background (iOS stops it almost immediately), and they have no API to schedule a local notification for a later time. A PWA cannot meet this requirement on phones. Capacitor's local notifications are scheduled with the operating system at timer start, so they fire offline with the screen off and the app closed.

## 2. Glossary

| Term | Meaning |
|---|---|
| **Routine** | A reusable template of tasks for one day. v1 has exactly one routine. |
| **Task** | One item in the routine: start time, end time, and a label. |
| **Label** | A category such as `learn_french`. Goals and stats are grouped by label. |
| **Day plan** | The routine applied to a specific date. Applying copies the routine's tasks into that date. |
| **Day task** | A task on a specific date. Starts as a copy of a routine task, and can be edited for that day only. |
| **Focus session** | A recorded period of Pomodoro focus time on one day task. The only source of progress. |
| **Active timer** | The single Pomodoro timer currently running, paused, or on a break. |
| **Goal** | A target focus duration for a label within a date range, e.g. `learn_french`, 10 hours, 1 to 31 Dec. |

## 3. Functional requirements

### FR-1 Routine

- FR-1.1 The app has a single routine (v1). The user can add, edit, and delete its tasks.
- FR-1.2 Each task has a start time, an end time, and a label.
- FR-1.3 Editing the routine does **not** change days it has already been applied to.

### FR-2 Tasks and labels

- FR-2.1 A task has `start` and `end` times (HH:mm, local time) and exactly one label.
- FR-2.2 `end` must be after `start` on the same day. Tasks crossing midnight are not supported in v1.
- FR-2.3 Tasks in the routine must not overlap. The same applies to day tasks within one day.
- FR-2.4 The user picks an existing label or creates one inline. A label has a unique name (case-insensitive) and a color.

### FR-3 Applying the routine to days

- FR-3.1 The user applies the routine to one date or a date range.
- FR-3.2 Applying creates day tasks for each date by copying the routine's current tasks.
- FR-3.3 If a date already has a day plan, the app asks before replacing it. Replacing deletes that day's tasks and focus sessions, and the warning says how much focus time will be lost.
- FR-3.4 The user can remove a day plan from a date, with the same warning.

### FR-4 Editing a single day

- FR-4.1 The user can add, edit (times, label), and delete day tasks on one date without changing the routine.
- FR-4.2 Deleting a day task that has focus sessions asks for confirmation and deletes those sessions.
- FR-4.3 Changing a day task's label moves its focus time to the new label in goal stats.

### FR-5 Pomodoro timer

- FR-5.1 Progress on a task is recorded only through the Pomodoro timer. There is no manual tick or manual duration entry.
- FR-5.2 Timer durations are configured globally in Settings:

  | Setting | Default |
  |---|---|
  | Focus length | 25 min |
  | Short break | 5 min |
  | Long break | 15 min |
  | Focus sessions before a long break | 4 |

- FR-5.3 The timer can run at any time of day, not only inside the task's scheduled slot. It tracks one of **today's** day tasks.
- FR-5.4 When the user opens the timer, the task scheduled for the current time is selected by default. The user can pick any other task from today.
- FR-5.5 Only one timer can be active. Starting a timer on another task asks for confirmation, then stops the current one (saving its partial focus time).
- FR-5.6 Controls: start, pause, resume, stop, and skip break.
- FR-5.7 Cycle:
  1. Focus phase runs for the focus length.
  2. When focus ends, the alert rings, the focus session is saved, and a break starts automatically. Every Nth focus session is followed by a long break, the others by a short break.
  3. When the break ends, the alert rings. The next focus phase starts only when the user taps start.
- FR-5.8 Only focus time counts toward progress. Break time is not recorded.
- FR-5.9 Stopping or switching during focus saves the partial focus time (rounded down to whole seconds, displayed in minutes).
- FR-5.10 Paused time does not count as focus time.
- FR-5.11 The timer survives the app being closed or killed. On reopen, the app works out what happened from stored timestamps (section 6.5).
- FR-5.12 A focus session that runs past midnight is credited in full to the day task it was started on.

### FR-6 Alerts

- FR-6.1 **Android and iOS apps:** when focus or a break ends, the phone plays a notification sound and shows a notification, even if the screen is off, the app is closed, and there is no network.
- FR-6.2 On iOS, the sound follows the ring/silent switch. In silent mode the phone vibrates only. This is accepted for v1. AlarmKit is deferred (section 9).
- FR-6.3 **Web:** alerts play a sound and show a browser notification while the app is open. The web version keeps the screen on during a timer (Screen Wake Lock) where supported. Alerts with the screen off or the tab closed are not guaranteed in the browser, and the app tells the user this the first time they start a timer on the web.
- FR-6.4 Alert sound: the system default notification sound in v1.

### FR-7 Progress and over-completion

- FR-7.1 A day task's progress is the sum of its focus sessions.
- FR-7.2 Progress can exceed the task's scheduled length. It is shown as, for example, "1h 20m of 1h (133%)".

### FR-8 Goals

- FR-8.1 A Goals screen lets the user create, edit, and delete goals.
- FR-8.2 A goal has a label, a target duration, a start date, and an end date. Goals do not repeat.
- FR-8.3 A label cannot have two goals with overlapping date ranges.

### FR-9 Statistics

For each active goal:

| Metric | Definition |
|---|---|
| **Done** | Sum of focus session minutes on day tasks with the goal's label, dated within the goal range, up to today. |
| **Target** | The goal's target duration. |
| **Scheduled to date** | Scheduled minutes of day tasks with this label from the goal's start date up to and including today. |
| **Scheduled total** | Scheduled minutes of day tasks with this label across the whole goal range. |
| **Expected by today** | `target × scheduled to date / scheduled total`. The goal is spread over the days that actually have this label scheduled, so days off don't count against the user. |
| **Ahead / behind** | `done − expected by today`. Positive is ahead. |
| **Planned remaining** | Scheduled minutes of day tasks with this label from tomorrow to the goal's end date. |
| **Projected total** | `done + today's unfinished scheduled time + planned remaining`. Today's block may still be in progress, so its unfinished part counts toward the plan. |

Example: goal 10h, 1 to 10 Dec. French is scheduled 2h on 6 of those days (12h total), 3 of them by today (6h). Expected by today is `10 × 6 / 12 = 5h`. With 4h done, the user is 1h behind.

Rules for "expected by today":

- FR-9.4 If **scheduled total is 0** (nothing planned for this label in the range), expected falls back to an even spread over calendar days: `target × days elapsed / total days`. The goal card shows "Nothing scheduled for this goal" so the user knows the plan is missing.
- FR-9.5 Today's scheduled minutes count in full toward "scheduled to date", so the target for today appears in the morning. The goal card can say "1h behind, including today's 2h block" while today's task is still to come.
- FR-9.6 The value is recalculated whenever the routine is applied, a day is edited, or a focus session is saved. Adding or removing scheduled time changes the expected value for the whole goal.

Also:

- FR-9.1 Today's progress: focus minutes / scheduled minutes across today's tasks. Can exceed 100%.
- FR-9.2 Per-label focus vs scheduled minutes for the last 7 days, as a bar chart.
- FR-9.3 A warning on a goal when the projected total is below target ("Plan falls short by 3h 20m").

### FR-10 Data portability

- FR-10.1 Export all data as a JSON file.
- FR-10.2 Import a JSON export, replacing existing data after confirmation.

Data stays on the device in v1, so export is the user's backup and the only way to move data between the web and mobile versions.

## 4. Non-functional requirements

- NFR-1 **Offline:** every feature works with no network after install or first load.
- NFR-2 **Alert timing (mobile):** the focus-end alert fires within 5 seconds of the scheduled time with the screen off, on a device that has granted the required permissions.
- NFR-3 **Timer accuracy:** recorded focus time is computed from timestamps, never from counting ticks, so it stays correct when the app is paused or killed by the OS.
- NFR-4 **Platforms:** Android 10+, iOS 16+, and the latest two versions of Chrome, Safari, Firefox, and Edge.
- NFR-5 **Responsive:** mobile first, usable from 360px wide up to desktop.
- NFR-6 **Performance:** first load under 3 seconds on a mid-range phone. Interactions under 100 ms.
- NFR-7 **Storage durability:** the web version calls `navigator.storage.persist()` on first run.
- NFR-8 **Privacy:** no data leaves the device. No analytics.
- NFR-9 **Accessibility:** all timer controls work with a keyboard and screen reader. The remaining time is announced at phase changes, not every second.

## 5. Out of scope for v1

- Multiple routines, or different routines per weekday
- Tasks that cross midnight
- Repeating goals
- Logging time for a label that is not in that day's plan
- Manual progress entry
- Custom alert sounds, widgets, device calendar integration
- Accounts, sync between devices, server push
- Running timers on past or future days' tasks

## 6. High-level design

### 6.1 Architecture

```
┌──────────────────────── Shared web app (React + TS) ────────────────────────┐
│  UI screens                                                                  │
│      │                                                                       │
│  State store (Zustand)                                                       │
│      │                                                                       │
│  Domain services: routine, day plans, timer engine, goal stats               │
│      │                                  │                                    │
│  Repository layer (Dexie → IndexedDB)   TimerAlerts interface                │
└─────────────────────────────────────────┬───────────────────────────────────┘
                                          │
                   ┌──────────────────────┴──────────────────────┐
                   │                                             │
        WebTimerAlerts (browser / PWA)            NativeTimerAlerts (Capacitor)
        - in-app sound + Notification API         - @capacitor/local-notifications
        - Screen Wake Lock                        - scheduled with the OS at start
        - service worker for offline              - fires with screen off / app killed
                   │                                             │
            GitHub Pages                          Android APK/AAB, iOS app
```

The platform is detected once at startup (`Capacitor.isNativePlatform()`) and the matching `TimerAlerts` implementation is injected. No other code checks the platform.

### 6.2 Tech stack

| Concern | Choice | Reason |
|---|---|---|
| Language | TypeScript | Type safety for timer and stats logic |
| UI | React + Vite | Familiar to a JS developer, fast builds |
| Native shell | Capacitor | Same web code on Android and iOS, native local notifications |
| Alerts (native) | `@capacitor/local-notifications` | OS-scheduled notifications with sound |
| App lifecycle | `@capacitor/app` | Detect resume to reconcile the timer |
| PWA | `vite-plugin-pwa` (Workbox) | Service worker and manifest for the web version |
| Storage | Dexie.js over IndexedDB | Works in the browser and inside the Capacitor web view |
| State | Zustand | Small, minimal boilerplate |
| Dates | `date-fns` | Date maths |
| Charts | Recharts | Statistics charts |
| Routing | React Router (hash router) | Avoids 404s on GitHub Pages, works in Capacitor |
| Tests | Vitest, React Testing Library, Playwright | |
| Web hosting | GitHub Pages via GitHub Actions | Free, HTTPS (required for service workers) |

**IndexedDB on mobile:** iOS can clear web view storage under storage pressure. If this becomes a problem, move the repository layer to `@capacitor-community/sqlite` on native. The repository interface keeps that change local to `db/`.

### 6.3 Data model

Times of day are **minutes since midnight** (0 to 1440). Dates are local **`YYYY-MM-DD` strings**. Timer timestamps are **epoch milliseconds**.

```ts
interface Label {
  id: string;              // UUID
  name: string;            // unique, case-insensitive
  color: string;           // hex
}

interface Routine {
  id: string;              // v1: one fixed routine
  name: string;
  updatedAt: string;
}

interface RoutineTask {
  id: string;
  routineId: string;
  labelId: string;
  startMin: number;        // 0..1439
  endMin: number;          // startMin < endMin <= 1440
}

interface DayPlan {
  date: string;            // "YYYY-MM-DD", primary key
  routineId: string;
  appliedAt: string;
  edited: boolean;         // true once a day task is changed by hand (FR-4)
}

interface DayTask {
  id: string;
  date: string;
  labelId: string;
  startMin: number;
  endMin: number;
  sourceRoutineTaskId: string | null;   // null if added by hand
  updatedAt: string;
}

interface FocusSession {
  id: string;
  dayTaskId: string;
  date: string;            // copied from the day task, for range queries
  labelId: string;         // copied from the day task, updated if the task's label changes
  startedAt: number;       // epoch ms
  endedAt: number;         // epoch ms
  focusSec: number;        // endedAt - startedAt minus paused time
}

interface Goal {
  id: string;
  labelId: string;
  targetMin: number;
  startDate: string;       // inclusive
  endDate: string;         // inclusive
}

interface TimerSettings {
  focusMin: number;                 // default 25
  shortBreakMin: number;            // default 5
  longBreakMin: number;             // default 15
  sessionsBeforeLongBreak: number;  // default 4
}

// Singleton. Present only while a timer is active.
interface ActiveTimer {
  dayTaskId: string;
  phase: 'focus' | 'shortBreak' | 'longBreak' | 'ready';  // ready = break over, waiting for the user
  phaseStartedAt: number;      // epoch ms
  phaseLengthSec: number;      // copied from settings when the phase starts
  pausedAt: number | null;     // epoch ms, null when running
  pausedTotalMs: number;       // paused time within the current phase
  focusCountInCycle: number;   // completed focus phases since the last long break
  nextBreakPhase: 'shortBreak' | 'longBreak';  // fixed at focus start, so alerts match the real break
  nextBreakSec: number;
}
```

**IndexedDB stores (Dexie):**

| Store | Key | Indexes |
|---|---|---|
| `labels` | `id` | `name` (unique) |
| `routines` | `id` | |
| `routineTasks` | `id` | `routineId` |
| `dayPlans` | `date` | |
| `dayTasks` | `id` | `date`, `[labelId+date]` |
| `focusSessions` | `id` | `dayTaskId`, `[labelId+date]` |
| `goals` | `id` | `labelId` |
| `settings` | key | |
| `activeTimer` | key | |

**Why day tasks are copies of routine tasks:** past days must keep the schedule they actually had, so routine edits don't change past stats (FR-1.3), and single-day edits don't change the routine (FR-4).

**Why focus is stored as sessions, not a running total:** sessions keep an audit trail with timestamps, allow progress over 100% with no special case, and make goal stats a sum over one index.

### 6.4 Timer engine

The timer engine is a set of pure functions in `domain/timer.ts`. It never relies on `setInterval` for correctness. The UI ticks once a second only to redraw the countdown.

```ts
remainingMs(t, now) = t.phaseLengthSec * 1000
                    - (now - t.phaseStartedAt - t.pausedTotalMs - (t.pausedAt ? now - t.pausedAt : 0))
```

| Action | Effect |
|---|---|
| **Start focus** | Write `ActiveTimer` with `phase = focus`. Call `alerts.schedule()` for the focus end **and** the following break end, so both ring even if the app is never reopened. |
| **Pause** | Set `pausedAt = now`. Call `alerts.cancelAll()`. |
| **Resume** | Add `now − pausedAt` to `pausedTotalMs`, clear `pausedAt`, reschedule both alerts from the new end times. |
| **Stop / switch task** | If in focus, save a `FocusSession` with the focus time so far. Cancel alerts. Delete `ActiveTimer`, which resets the cycle. |
| **Focus ends** | Save a `FocusSession` with the full focus length, ending at the **scheduled** end time. Increment `focusCountInCycle`. Move to the short or long break. |
| **Break ends** | Move to `phase = ready`. If it was a long break, reset `focusCountInCycle`. Show "Start next focus", which keeps the cycle count. |
| **Skip break** | Cancel the break-end alert and treat the break as ended. |

### 6.5 Reconciliation after the app was closed

The OS may kill the app while the phone is locked. On app start and on every resume (`App` `resume` event on native, `visibilitychange` on web), the engine runs `reconcile(activeTimer, now)`:

1. If the current phase has not ended, redraw and continue.
2. If focus ended while the app was closed, save the focus session with `endedAt` = the scheduled focus end, not `now`. Time spent after the alert rang is not credited.
3. If the following break has also ended, finish the cycle as in "Break ends".

This makes recorded focus time correct regardless of what the OS did to the app process.

### 6.6 Alerts

```ts
interface TimerAlerts {
  requestPermission(): Promise<'granted' | 'denied'>;
  schedule(alerts: { id: number; at: number; title: string; body: string }[]): Promise<void>;
  cancelAll(): Promise<void>;
  onForegroundAlert(handler: (id: number) => void): void;  // play in-app sound when the app is open
}
```

**NativeTimerAlerts (Capacitor)**
- Uses `LocalNotifications.schedule` with `schedule: { at, allowWhileIdle: true }`.
- **Android:** creates a notification channel with high importance and the default sound. Needs the `POST_NOTIFICATIONS` permission (Android 13+) and exact alarm access (`SCHEDULE_EXACT_ALARM`, granted by the user in system settings on Android 14+). Without exact alarm access, alerts can be several minutes late in Doze. The app checks this permission on first timer start and sends the user to the settings screen if it is missing.
- **iOS:** requests notification permission with sound. Uses the Time Sensitive interruption level so alerts get through Focus modes (needs the Time Sensitive Notifications capability in Xcode).
- **OEM battery restrictions** (Xiaomi, Oppo, Vivo, some Samsung): exact alarms usually still fire, but the settings screen links to instructions for turning off battery optimization for the app.

**WebTimerAlerts (browser / PWA)**
- Requests `Notification` permission, plays a short audio clip, and shows a notification at phase end using an in-page timer.
- Requests a Screen Wake Lock while a timer runs and re-acquires it on `visibilitychange`.
- Reconciliation (6.5) still records correct focus time if the alert was missed.

### 6.7 Key flows

**Apply routine (FR-3):** in one Dexie transaction, delete existing day tasks and their focus sessions for confirmed dates, write `DayPlan` rows, and copy each routine task into a day task.

**Goal stats (FR-9):** for each goal, query `focusSessions` and `dayTasks` by `[labelId+date]` between `[labelId, startDate]` and `[labelId, endDate]`:

```ts
len(t)           = t.endMin - t.startMin
done             = Σ focusSec / 60   over sessions  with date <= today
scheduledToDate  = Σ len(t)          over day tasks with date <= today
scheduledTotal   = Σ len(t)          over all day tasks in the range
plannedRemaining = scheduledTotal - scheduledToDate   // from tomorrow
todayRemaining   = max(0, scheduledToday - doneToday)

expected = scheduledTotal > 0
  ? targetMin * scheduledToDate / scheduledTotal
  : targetMin * clamp(daysElapsed, 0, totalDays) / totalDays   // fallback, FR-9.4

aheadBehind = done - expected
projected   = done + todayRemaining + plannedRemaining
```

Data per user is small (thousands of rows per year), so stats are computed on demand with no caching.

### 6.8 Screens

| Screen | Purpose |
|---|---|
| **Today** (home) | Today's tasks as a timeline with progress bars. Tap a task to open the timer on it. Date picker to view other days. |
| **Timer** | Countdown, phase, task name, start/pause/resume/stop/skip break. A small timer bar stays visible on other screens while a timer is active. |
| **Day editor** | Add, edit, delete tasks for one date (FR-4). |
| **Routine** | Edit the routine's tasks and labels. |
| **Apply** | Pick a date or range and apply the routine. |
| **Goals** | Create, edit, delete goals. |
| **Statistics** | Goal cards, today's progress, 7-day chart. |
| **Settings** | Timer durations, notification permission status, battery instructions (Android), export/import. |

### 6.9 Project structure

```
src/
  app/              routing, layout, providers, platform detection
  features/
    today/          timeline, task row
    timer/          timer screen, timer bar
    day-editor/
    routine/        routine editor, label picker
    apply/
    goals/
    statistics/
    settings/
  domain/           pure functions: time maths, timer engine, reconciliation, goal stats, validation
  platform/
    alerts/         TimerAlerts interface, web and native implementations
  db/               Dexie schema, repositories, migrations
  store/            Zustand stores
public/             manifest, icons, alert sound
android/            Capacitor Android project (generated)
ios/                Capacitor iOS project (generated)
```

`domain/` has no React, Dexie, or Capacitor imports, so the timer and stats logic is unit tested with a fake clock.

### 6.10 Build and release

- **Web:** GitHub Actions builds with Vite and deploys to GitHub Pages.
- **Android:** `npx cap sync android`, then build an APK or AAB with Gradle. Can be done on Linux.
- **iOS:** needs Xcode on a Mac (or a macOS CI runner) and an Apple Developer account to install on devices or publish.

## 7. Validation rules

| Rule | Where |
|---|---|
| `0 <= startMin < endMin <= 1440` | Routine and day task forms |
| No overlapping tasks in the routine or within one day | Routine and day task forms |
| Timer settings: focus 1 to 120 min, breaks 1 to 60 min, long-break interval 1 to 10 | Settings |
| `targetMin > 0`, `startDate <= endDate` | Goal form |
| No two goals for one label with overlapping ranges | Goal form |
| Label name not empty and unique | Label picker |
| Timer can only start on a day task dated today | Timer |

## 8. Testing

- **Unit (`domain/`):** timer remaining-time maths, pause/resume, reconciliation when the app was closed during focus, during break, and across both; long-break counting; goal stats edge cases (goal not started, ended, last day, over-completion, nothing scheduled in range, days with no plan in the middle of the range, scheduled time added or removed after the goal was created).
- **Component:** timer controls, task switch confirmation, day editor overlap errors.
- **End-to-end (Playwright, web):** create routine, apply to a week, run a short focus session with a 1-minute setting, check the Statistics screen. Repeat with the network off.
- **Manual on real devices (required before release):**
  - Android: start a 25-minute timer, lock the screen, and confirm the alert rings on time. Repeat with the device forced into Doze (`adb shell dumpsys deviceidle force-idle`), with the app swiped away, and on at least one Xiaomi or Samsung phone.
  - iOS: same, with the app swiped away, in a Focus mode, and in silent mode.

## 9. Future

- Server push for web reminders (Cloudflare Worker + Durable Object alarm), if browser alerts prove insufficient.
- iOS AlarmKit (iOS 26+) so alerts ring through silent mode.
- Sync between devices, which needs accounts and conflict handling. Every record already has a UUID, and writes go through the repository layer.

## 10. Decisions

| Question | Decision |
|---|---|
| iOS silent mode | Vibrate-only is accepted for v1. AlarmKit is deferred (FR-6.2, section 9). |
| Break auto-start | The break starts automatically when focus ends. The next focus waits for the user to tap start (FR-5.7). |
| Expected pace | Based on scheduled hours for the label, with a calendar-day fallback when nothing is scheduled (FR-9, FR-9.4). |
| Timer across midnight | Credited in full to the day the session started (FR-5.12). |

No open questions remain.
