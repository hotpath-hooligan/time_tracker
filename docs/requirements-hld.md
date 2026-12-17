# Time Tracker: Requirements and High-Level Design

Status: Draft v0.4
Date: 2026-12-11

## 1. Overview

A time-blocking app, similar to TimeTune, with a built-in Pomodoro timer. The user defines a daily routine of time blocks, applies it to days, and tracks progress on each task only by running a Pomodoro timer on it. Goals set a target number of focus hours per label, and a Statistics screen shows whether the user is ahead or behind.

The app is one React web codebase shipped two ways:

- **Web (PWA):** runs in any modern browser, installable, works offline. Hosted on GitHub Pages.
- **Android and iOS (Capacitor):** the same web code wrapped as native apps, so the Pomodoro alert can ring with the screen off.

Every user signs in with Google. Data is stored on the device first, so the app works offline, and syncs through a Cloudflare Worker backed by a D1 (SQLite) database, so the same account sees the same data on the web, Android, and iOS.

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
| **Account** | A user identified by their Google account (the ID token's `sub` claim). |
| **Session token** | A random token the Worker issues after sign-in. The app sends it with every API request. |
| **Synced record** | Any stored item that syncs: label, routine, routine task, day plan, day task, focus session, goal, timer settings. |
| **Tombstone** | A record marked as deleted, kept so other devices learn about the delete. |
| **Pending change** | A local change not yet accepted by the server. |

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
- FR-2.5 Labels cannot be renamed or deleted in v1. (Label IDs are derived from the name, 6.3.)
- FR-2.6 Each label has a **Track time** setting, on by default. It is chosen when the label is created and can be changed in Settings. Tasks with an untracked label (lunch, commute) appear on the day greyed out, cannot be timed, and are left out of all progress, goal and statistics totals. A label with goals cannot be made untracked; its goals must be deleted first. Focus time already recorded on a label that becomes untracked is kept, and counts again if tracking is turned back on.
- FR-2.7 Each task (routine or day) also has a **Track time for this task** checkbox, which starts from its label's setting. Changing it affects only that task, for example not tracking one day's LLD block; it is stored only when it differs from the label, so the task otherwise follows later changes to the label. A routine task's setting is copied to the day tasks made from it, and both parts of a task that runs past midnight get it. An untracked task is treated like a task with an untracked label (FR-2.6) and does not count towards goals. A task with focus time recorded, or a running timer, can't be turned off.

### FR-3 Applying the routine to days

- FR-3.1 The user applies the routine to one date or a date range.
- FR-3.2 Applying creates day tasks for each date by copying the routine's current tasks.
- FR-3.3 If a date already has a day plan, the app asks before replacing it. Replacing deletes that day's tasks and focus sessions, and the warning says how much focus time will be lost.
- FR-3.4 The user can remove a day plan from a date, with the same warning.

### FR-4 Editing a single day

- FR-4.1 The user can add, edit (times, label), and delete day tasks on one date without changing the routine. On Today, holding a task (long-press, or right-click with a mouse) opens it for editing; tapping still opens the timer or the time log. A day can be planned entirely by hand: no routine is needed.
- FR-4.2 Deleting a day task that has focus sessions asks for confirmation and deletes those sessions.
- FR-4.3 Changing a day task's label moves its focus time to the new label in goal stats.
- FR-4.4 A day task whose end time is before its start time runs past midnight. It is saved as two day tasks with the same label: the start time to 24:00 on that date, and 00:00 to the end time on the next date. Both are saved or neither is (for example, when the part after midnight overlaps a task). An end time of 00:00 means midnight. Routine tasks can't run past midnight, because applying the routine to one date would change the next date's plan.

### FR-5 Pomodoro timer

- FR-5.1 Progress on a task is recorded through the Pomodoro timer. There is no done checkbox. Time the timer missed can be corrected by hand afterwards (FR-7.3).
- FR-5.2 Timer durations are configured globally in Settings:

  | Setting | Default |
  |---|---|
  | Focus length | 25 min |
  | Short break | 5 min |
  | Long break | 15 min |
  | Focus sessions before a long break | 4 |

- FR-5.3 The timer can run outside the task's scheduled slot only before it: it can start early, but stops at the slot's end (FR-5.13). It tracks one of **today's** day tasks.
- FR-5.4 When the user opens the timer, the task scheduled for the current time is selected by default, or else the next task to come. The user can pick any other task from today.
- FR-5.5 Only one timer can be active. Starting a timer on another task asks for confirmation, then stops the current one (saving its partial focus time).
- FR-5.6 Controls: start, pause, resume, stop, and skip break.
- FR-5.7 Cycle:
  1. Focus phase runs for the focus length.
  2. When focus ends, the alert rings, the focus session is saved, and a break starts automatically. Every Nth focus session is followed by a long break, the others by a short break.
  3. When the break ends, the alert rings. The next focus phase starts only when the user taps start.
  4. The count toward the long break carries on when the user stops the timer or switches to another task. A focus that was stopped part way doesn't count. A long break, even one cut short, starts a new cycle, and so does the first focus of a new day.
- FR-5.8 Only focus time counts toward progress. Break time is not recorded.
- FR-5.9 Stopping or switching during focus saves the partial focus time (rounded down to whole seconds, displayed in minutes).
- FR-5.10 Paused time does not count as focus time.
- FR-5.11 The timer survives the app being closed or killed. On reopen, the app works out what happened from stored timestamps (section 6.5).
- FR-5.12 A focus session that runs past midnight is credited in full to the day task it was started on.
- FR-5.13 **The time slot is a limit.** A focus can't run past the end of its task's time slot. It can start before the slot begins, but not once the slot has ended; under 1 minute left counts as ended. A focus is cut short at the slot's end, and the break after it runs as usual, with alerts that say the task's time is done. A pause can't carry a focus past the slot's end: on resume the focus is shortened to end there, or, if the slot is already over, ends at once and its focus time is saved. With the slot over, the Timer screen says so and offers the next task still to come. To keep working on a task, the user makes it end later: the Timer screen's link opens the task's editor on Today (FR-4.1).

### FR-6 Alerts

- FR-6.1 **Android and iOS apps:** when focus or a break ends, the phone plays a notification sound and shows a notification, even if the screen is off, the app is closed, and there is no network.
- FR-6.2 On iOS, the sound follows the ring/silent switch. In silent mode the phone vibrates only. This is accepted for v1. AlarmKit is deferred (section 9).
- FR-6.3 **Web:** alerts play a sound and show a browser notification while the app is open. The web version keeps the screen on during a timer (Screen Wake Lock) where supported. Alerts with the screen off or the tab closed are not guaranteed in the browser, and the app tells the user this the first time they start a timer on the web.
- FR-6.4 Alert sound: the system default notification sound in the apps. On the web, a built-in chime of three rising notes played twice (about 2 seconds). Browsers only play sound that a tap unlocked, so the chime is unlocked when the user taps Start focus or Resume, and, because a reload forgets that tap while a timer may still be running, on the first tap or key press anywhere after the page loads.
- FR-6.5 **Sound on/off and Test sound** in Settings. The choice is per device (stored on the device, not synced) and on by default. With sound off, alerts still show as notifications: silent in the browser, and on Android through a separate low-importance channel (no sound or banner). Test sound plays the alert now: the chime on the web, a test notification in the apps, shown at once rather than scheduled (Android can deliver an alarm set a second ahead several seconds late).

### FR-7 Progress and over-completion

- FR-7.1 A day task's progress is the sum of its focus sessions.
- FR-7.2 Progress can exceed the task's scheduled length (by starting early, or with time added by hand). It is shown as, for example, "1h 20m of 1h (133%)".
- FR-7.3 **Adjusting time.** For a tracked task dated today or earlier, the user can open its time log, which lists the task's focus sessions. There they can add minutes that the timer missed (1 to 1440 per entry, saved as a session marked "added by hand") and remove a wrong session, from the timer or added by hand. Future days cannot be adjusted. The time log opens from a task on a past day (Today screen, earlier date) and from **Adjust time** on the Timer screen.

- FR-7.4 **Session notes.** Any focus session can have a one-line note (up to 200 characters), such as "finished chapter 3". Notes are added, edited and cleared in the time log, as an optional field when adding time by hand, and on the Timer screen during the break for the session that just ended. Notes sync with the session.

### FR-8 Goals

- FR-8.1 A Goals screen lets the user create, edit, and delete goals.
- FR-8.2 A goal has a label, a target duration, a start date, and an end date. Goals do not repeat.
- FR-8.3 A label cannot have two goals with overlapping date ranges.
- FR-8.4 **Checklist.** Tapping a goal opens its page: its progress, and a checklist of what to get done. Items work as in a todo list, with descriptions (FR-12.2, FR-12.3, FR-12.6), but appear only under their goal, not in the Todo tab. The Goals screen shows how many are done ("3 of 8 done"). Ticking items does not change the goal's pace, which is based on time only.
- FR-8.5 Deleting a goal deletes its checklist, and asks for confirmation if there is one.

### FR-9 Statistics

For each active goal:

| Metric | Definition |
|---|---|
| **Done** | Sum of focus session minutes on day tasks with the goal's label, dated within the goal range, up to today. |
| **Target** | The goal's target duration. |
| **Scheduled to date** | Scheduled minutes of day tasks with this label from the goal's start date up to now: earlier days in full, and today's tasks that have ended (FR-9.5). |
| **Scheduled total** | Scheduled minutes of day tasks with this label across the whole goal range. |
| **Expected by today** | `target × scheduled to date / scheduled total`. The goal is spread over the days that actually have this label scheduled, so days off don't count against the user. |
| **Ahead / behind** | `done − expected by today`. Positive is ahead. |
| **Planned remaining** | Scheduled minutes of day tasks with this label from tomorrow to the goal's end date. |
| **Projected total** | `done + today's unfinished scheduled time + planned remaining`. Today's block may still be in progress, so its unfinished part counts toward the plan. |

The goal card shows only **Done** of **Target** with a percentage, **Ahead / behind** ("2h behind", "On track"), and the FR-9.3 and FR-9.4 warnings. The other values are used to work these out and are not shown.

Example: goal 10h, 1 to 10 Dec. French is scheduled 2h on 6 of those days (12h total), and 3 of those blocks have ended by now (6h). Expected by today is `10 × 6 / 12 = 5h`. With 4h done, the user is 1h behind.

Rules for "expected by today":

- FR-9.4 If **scheduled total is 0** (nothing planned for this label in the range), expected falls back to an even spread over calendar days: `target × days elapsed / total days`. Only full days count as elapsed: today isn't expected until it is over, so a new goal never says "behind" on its first day. The goal card shows "Nothing scheduled for this goal" so the user knows the plan is missing.
- FR-9.5 A task of today counts toward "scheduled to date" only once its end time has passed. Before then it isn't expected yet, so the card never says "behind" for a block that is still to come. If the user skips the block, they are behind from its end time.
- FR-9.6 The value is recalculated whenever the routine is applied, a day is edited, a focus session is saved, and as the time of day passes the end of a task. Adding or removing scheduled time changes the expected value for the whole goal.

Also:

- FR-9.1 Today's progress: focus minutes / scheduled minutes across today's tracked tasks. Can exceed 100%.
- FR-9.2 **Time by label:** focus vs scheduled minutes for every tracked label, with or without a goal, over the last 7 days, the last 30 days, or all time. Shown as a bar chart and a table with a total row, most-focused label first.
- FR-9.3 A warning on a goal when the projected total is below target, with the extra time a day that closes the gap: "Plan falls short by 11h. Add about 30m a day to reach 50h." The extra time is `shortfall / days left`, where days left are the days from today to the end date with this label scheduled, not counting today once its tasks are done. If none are scheduled, the calendar days from today to the end date are used. The hint is left out when no days are left.
- FR-9.8 **Labels without a goal:** a card for each tracked label that has no active goal and was scheduled or focused in the last 14 days. It shows today and yesterday, this week (Monday to today) and last week (Monday to Sunday), the average a day over the 7 days before today, and a 14-day bar sparkline. Cards are ordered by this week's time. These are open-ended goals: time spent, with no target or pace.
- FR-9.9 **Daily focus:** focus time per day across all tracked labels, as a bar chart with a 7-day average trend line, over the last 14, 30 or 90 days, with the period's total and daily average.
- FR-9.10 **Label page:** every goal card, label card, and label in the Time by label table opens the label's page. It shows the label's goal card (if it has an active goal), the FR-9.8 figures, and the FR-9.9 chart for that label alone.

### FR-10 Accounts and sign-in

- FR-10.1 The app requires a Google account. Until the user signs in, it shows only the sign-in screen. There is no anonymous or local-only mode.
- FR-10.2 Sign-in uses Google only: Google Identity Services on the web, and the native Google sign-in on Android and iOS.
- FR-10.3 The first sign-in on a device needs a network connection. After that, the app opens and works offline (NFR-1).
- FR-10.4 The user stays signed in until they sign out or the session expires (90 days without use). When the session expires, the app keeps working on local data and asks the user to sign in again before syncing.
- FR-10.5 Settings shows the signed-in email, a **Sign out** button, and a **Delete account** button.
- FR-10.6 **Sign out** removes the account's data from the device. If there are pending changes that cannot be uploaded (for example, offline), the app says how many will be lost and asks for confirmation.
- FR-10.7 **Delete account** asks for confirmation, then deletes all of the user's data on the server and on the device.
- FR-10.8 Signing in with a different Google account on the same device shows only that account's data.

### FR-11 Sync

- FR-11.1 All synced records sync between every device signed in to the same account. The active timer does not sync: it stays on the device where it runs (HLD 6.11).
- FR-11.2 Every change is saved locally first. Syncing happens in the background and never blocks the UI.
- FR-11.3 Sync runs when the app starts, when it returns to the foreground, when the network comes back, a few seconds after any local change, and every 5 minutes while the app is open.
- FR-11.4 If two devices change the same record, the change made last (by device clock) wins for the whole record.
- FR-11.5 Deletes sync. A record deleted on one device is deleted on the others.
- FR-11.6 Applying the routine to the same day on two devices gives the same tasks, not duplicates. Creating a label with the same name on two devices gives one label.
- FR-11.7 Settings shows the sync status: last synced time, number of pending changes, and an error message if the last sync failed. A **Sync now** button runs a sync immediately.

### FR-12 Todo lists

Todo lists are separate from the plan: they have nothing to do with tasks, labels, the timer, goals or statistics. A goal's checklist (FR-8.4) uses the same kind of items but is not a todo list.

- FR-12.1 The user can create, rename and delete any number of named lists (name 1 to 60 characters). Deleting a list asks for confirmation and deletes its items.
- FR-12.2 A list holds items: one line of text each (1 to 300 characters) with a done checkbox. The user can add, tick and untick, open, and delete items. Deleting items that have a description (FR-12.6), one by one or with **Clear done**, asks for confirmation.
- FR-12.3 Open items are shown oldest first, then done items, most recently ticked first, struck through. **Clear done** deletes the list's done items.
- FR-12.4 Lists and items sync like every other record (FR-11).
- FR-12.5 Todo is a tab in the bottom bar, which reads Today, Stats, Todo, Routine, Goals. Settings moved out of the bar to a gear button on the Today screen.
- FR-12.6 **Descriptions.** Tapping an item opens its page, where its text can be edited and a description added: up to 15,000 characters, with bold, italic, strikethrough, headings, bullet and numbered lists, links, and code blocks. Both save as they are typed. While typing on a touch screen, the formatting toolbar sits above the keyboard in place of the tab bar. Items with a description show an icon in their list. Images are not supported, because a synced record can be at most 64 KB (6.12).

## 4. Non-functional requirements

- NFR-1 **Offline:** after the first sign-in, every feature except sign-in and account deletion works with no network. Changes sync when the network returns.
- NFR-2 **Alert timing (mobile):** the focus-end alert fires within 5 seconds of the scheduled time with the screen off, on a device that has granted the required permissions.
- NFR-3 **Timer accuracy:** recorded focus time is computed from timestamps, never from counting ticks, so it stays correct when the app is paused or killed by the OS.
- NFR-4 **Platforms:** Android 10+, iOS 16+, and the latest two versions of Chrome, Safari, Firefox, and Edge.
- NFR-5 **Responsive:** mobile first, usable from 360px wide up to desktop.
- NFR-6 **Performance:** first load under 3 seconds on a mid-range phone. Interactions under 100 ms.
- NFR-7 **Storage durability:** the web version calls `navigator.storage.persist()` on first run.
- NFR-8 **Privacy:** the user's data is stored on the device and in Cloudflare D1, linked to their Google account ID and email. It is used only to sync the user's own devices. No analytics, no sharing. Deleting the account deletes the server copy (FR-10.7).
- NFR-10 **Security:** the server verifies every Google ID token's signature, issuer, audience, and expiry. Session tokens are random and stored only as SHA-256 hashes. Every database query is scoped to the user from the session, never to an ID sent by the client.
- NFR-11 **Sync cost:** stays within the Cloudflare Workers free plan for a single user (each sync request uses at most a few D1 queries, using `batch()`).
- NFR-9 **Accessibility:** all timer controls work with a keyboard and screen reader. The remaining time is announced at phase changes, not every second.

## 5. Out of scope for v1

- Multiple routines, or different routines per weekday
- Tasks that cross midnight
- Repeating goals
- Logging time for a label that is not in that day's plan
- A done checkbox, or entering time for a day that hasn't started (time can only be corrected afterwards, FR-7.3)
- Custom alert sounds, widgets, device calendar integration
- Server push reminders (web)
- Sign-in providers other than Google, and using the app without an account
- Real-time sync (changes appear on other devices at the next sync, within about 5 minutes or on resume)
- Sharing data between accounts
- Showing or resolving sync conflicts in the UI (last write wins, FR-11.4)
- Moving data saved before sign-in into an account
- Running timers on past or future days' tasks

## 6. High-level design

### 6.1 Architecture

```
┌──────────────────────── Shared web app (React + TS) ────────────────────────┐
│  UI screens                                                                  │
│      │                                                                       │
│  Domain services: routine, day plans, timer engine, goal stats               │
│      │                                  │                                    │
│  Repository layer (Dexie → IndexedDB)   TimerAlerts interface                │
│      │  every write also records a pending change                            │
│  Sync engine ── push pending / pull changes ──┐                              │
│  Auth (Google sign-in → session token)        │                              │
└───────────────────────────────────────────────┼──────────────────────────────┘
                                                │ HTTPS, Bearer session token
                                                ▼
                         Cloudflare Worker (server/)
                         - POST /auth/google: verify Google ID token, issue session
                         - POST /sync/push, GET /sync/pull
                         - DELETE /account
                                                │
                                         Cloudflare D1 (SQLite)
                                         users, sessions, records

   WebTimerAlerts (browser / PWA)          NativeTimerAlerts (Capacitor)
   GitHub Pages                            Android APK/AAB, iOS app
```

The platform is detected once at startup (`Capacitor.isNativePlatform()`) and the matching `TimerAlerts` implementation is injected. No other code checks the platform, except the sign-in plugin setup.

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
| Rich text | Tiptap | Todo descriptions. Loaded only when an item is opened |
| Routing | React Router (hash router) | Avoids 404s on GitHub Pages, works in Capacitor |
| Tests | Vitest, React Testing Library, Playwright | |
| Web hosting | GitHub Pages via GitHub Actions | Free, HTTPS (required for service workers) |
| Sign-in | `@capgo/capacitor-social-login` (Google) | One API for web, Android (Credential Manager), and iOS. Returns a Google ID token |
| API | Cloudflare Workers, TypeScript | Small HTTP API close to users, generous free plan |
| Server database | Cloudflare D1 (SQLite) | Managed SQLite. `batch()` runs many statements as one transaction |
| Token verification | `jose` | Verifies Google ID tokens against Google's published keys, runs on Workers |
| Server tooling | `wrangler`, `@cloudflare/vitest-pool-workers` | Local dev with a local D1, migrations, deploy, and tests inside the Workers runtime |

**IndexedDB on mobile:** iOS can clear web view storage under storage pressure. If this becomes a problem, move the repository layer to `@capacitor-community/sqlite` on native. The repository interface keeps that change local to `db/`.

### 6.3 Data model

Times of day are **minutes since midnight** (0 to 1440). Dates are local **`YYYY-MM-DD` strings**. Timer timestamps are **epoch milliseconds**.

Every synced record also has `updatedAt: number` (epoch ms, set on every local write) for last-write-wins. Deleted records are removed from their table and remembered in a local `tombstones` store (6.11).

```ts
interface Label {
  id: string;              // derived from the name: "lbl:" + lower-cased name (FR-11.6)
  name: string;            // unique, case-insensitive
  color: string;           // hex
  tracked?: boolean;       // FR-2.6; missing (older labels) means tracked
  updatedAt: number;
}

interface Routine {
  id: string;              // v1: one fixed routine, id "default"
  name: string;
  updatedAt: number;
}

interface RoutineTask {
  id: string;              // UUID
  routineId: string;
  labelId: string;
  startMin: number;        // 0..1439
  endMin: number;          // startMin < endMin <= 1440
  tracked?: boolean;       // FR-2.7; missing means follow the label
  updatedAt: number;
}

interface DayPlan {
  date: string;            // "YYYY-MM-DD", primary key
  routineId: string;
  appliedAt: number;
  edited: boolean;         // true once a day task is changed by hand (FR-4)
  updatedAt: number;
}

interface DayTask {
  id: string;              // from the routine: date + ":" + routineTaskId (FR-11.6). Added by hand: UUID
  date: string;
  labelId: string;
  startMin: number;
  endMin: number;
  sourceRoutineTaskId: string | null;   // null if added by hand
  tracked?: boolean;       // FR-2.7; missing means follow the label
  updatedAt: number;
}

interface FocusSession {
  id: string;
  dayTaskId: string;
  date: string;            // copied from the day task, for range queries
  labelId: string;         // copied from the day task, updated if the task's label changes
  startedAt: number;       // epoch ms
  endedAt: number;         // epoch ms
  focusSec: number;        // endedAt - startedAt minus paused time
  manual?: boolean;        // FR-7.3: added by hand; startedAt = endedAt = when it was added
  updatedAt: number;
}

interface Goal {
  id: string;
  labelId: string;
  targetMin: number;
  startDate: string;       // inclusive
  endDate: string;         // inclusive
  updatedAt: number;
}

interface TodoList {       // FR-12
  id: string;              // UUID
  name: string;
  createdAt: number;       // epoch ms; lists are shown oldest first
  updatedAt: number;
}

interface TodoItem {       // FR-12
  id: string;              // UUID
  listId: string;          // a TodoList's id, or a Goal's id for its checklist (FR-8.4)
  text: string;
  description?: string;    // FR-12.6: the editor's HTML; absent when empty
  done: boolean;
  createdAt: number;       // epoch ms
  doneAt: number | null;   // when ticked, for ordering done items
  updatedAt: number;
}

interface TimerSettings {
  focusMin: number;                 // default 25
  shortBreakMin: number;            // default 5
  longBreakMin: number;             // default 15
  sessionsBeforeLongBreak: number;  // default 4
  updatedAt: number;                // stored as a synced record with id "timer"
}

// Device-local, not synced.
interface PendingChange { kind: RecordKind; id: string; updatedAt: number; deleted: boolean }
interface Tombstone     { kind: RecordKind; id: string; updatedAt: number }
interface SyncState     { lastRev: number; lastSyncedAt: number | null; lastError: string | null }
type RecordKind = 'label' | 'routine' | 'routineTask' | 'dayPlan' | 'dayTask' | 'focusSession' | 'goal' | 'settings'
                | 'todoList' | 'todoItem';

// Singleton. Where the focus cycle stands; outlives the timer (FR-5.7). Device-local, not synced.
interface TimerCycle {
  focusCount: number;          // completed focus phases since the last long break
  at: number;                  // epoch ms the timer's phase started; an earlier day starts a new cycle
}

// Singleton. Present only while a timer is active. Device-local, not synced.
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
  usesUpTask?: boolean;        // this focus runs to the slot's end (FR-5.13)
  slotEndAt?: number;          // epoch ms the task's slot ends; a focus never runs past it
}
```

**IndexedDB stores (Dexie):**

| Store | Key | Indexes |
|---|---|---|
| `labels` | `id` | `name` |
| `routines` | `id` | |
| `routineTasks` | `id` | `routineId` |
| `dayPlans` | `date` | |
| `dayTasks` | `id` | `date`, `[labelId+date]` |
| `focusSessions` | `id` | `dayTaskId`, `[labelId+date]` |
| `goals` | `id` | `labelId` |
| `settings` | key | |
| `todoLists` | `id` | |
| `todoItems` | `id` | `listId` |
| `activeTimer` | key | |
| `timerCycle` | key | |
| `pendingChanges` | `[kind+id]` | |
| `tombstones` | `[kind+id]` | |
| `syncState` | key | |

**One local database per account.** The IndexedDB database is named `time-tracker-<userId>`. Signing out deletes it (FR-10.6), and a different account on the same device opens its own database (FR-10.8). The session token and user profile are stored in a small separate database, `time-tracker-auth`.

**Why day tasks are copies of routine tasks:** past days must keep the schedule they actually had, so routine edits don't change past stats (FR-1.3), and single-day edits don't change the routine (FR-4).

**Why some IDs are derived instead of random (FR-11.6):** two offline devices that apply the routine to the same day, or create the same label, must produce the same records. Otherwise sync would merge them into duplicates. Day tasks copied from the routine use `date:routineTaskId`, and labels use their lower-cased name. Labels cannot be renamed in v1, so a name-based ID is stable. Day plans already use the date as their key.

**Why focus is stored as sessions, not a running total:** sessions keep an audit trail with timestamps, allow progress over 100% with no special case, and make goal stats a sum over one index.

### 6.4 Timer engine

The timer engine is a set of pure functions in `domain/timer.ts`. It never relies on `setInterval` for correctness. The UI ticks once a second only to redraw the countdown.

```ts
remainingMs(t, now) = t.phaseLengthSec * 1000
                    - (now - t.phaseStartedAt - t.pausedTotalMs - (t.pausedAt ? now - t.pausedAt : 0))
```

| Action | Effect |
|---|---|
| **Start focus** | Refuse if the task's slot has ended (FR-5.13). Write `ActiveTimer` with `phase = focus`, a length of the focus setting or the time to the slot's end, whichever is shorter, and `slotEndAt`. Call `alerts.replace()` with the focus end **and** the following break end, so both ring even if the app is never reopened. |
| **Pause** | Set `pausedAt = now`. Clear the alerts (`alerts.replace([])`). |
| **Resume** | Add `now − pausedAt` to `pausedTotalMs`, clear `pausedAt`. If the focus would now end after `slotEndAt`, shorten it to end there, or end it now if the slot is over (FR-5.13). Reschedule both alerts from the new end times. |
| **Stop / switch task** | If in focus, save a `FocusSession` with the focus time so far. Cancel alerts. Delete `ActiveTimer`. The cycle is kept in `timerCycle` (below), so the next focus carries it on. |
| **Focus ends** | Save a `FocusSession` with the full focus length, ending at the **scheduled** end time. Increment `focusCountInCycle`. Move to the short or long break. |
| **Break ends** | Move to `phase = ready`. If it was a long break, reset `focusCountInCycle`. Show "Start next focus", which keeps the cycle count. |
| **Cycle** | Every timer save also saves where the cycle stands in `timerCycle`: the completed focus count, with a break counted as over (so 0 during or after a long break), and when the timer's phase started. A new focus continues from the current timer, or else from `timerCycle`, unless that was on an earlier day (FR-5.7). |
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
  // The alerts to have from now on. See the rules below.
  replace(alerts: { id: number; at: number; title: string; body: string }[]): Promise<void>;
  onForegroundAlert(handler: (id: number) => void): void;  // play in-app sound when the app is open
}
```

After every timer action and every reconcile, the service passes `replace()` the alerts still to come. It changes only what differs:
- An alert already scheduled the same is left alone. On Android, an alarm set less than 5 seconds ahead is delayed to 5 seconds, so rescheduling it when the app is opened just before a phase ends would make it late.
- An alert whose time has come is never cancelled. With the app open, the on-screen countdown reaches zero and the app reconciles at the same moment the alert is due, sometimes before Android has delivered it; cancelling it then silenced the chime. In the browser, where the page's timer for it may run late, it rings at once.
- Other alerts are cancelled.

So nothing changes when a phase ends: the break end alert set at focus start stands. This matters most with the screen locked. The alert wakes the phone, the app catches up in the background, and the phone can go back to sleep partway through. Cancelling everything and rescheduling, as the app first did, could leave the break end alert cancelled.

**NativeTimerAlerts (Capacitor)**
- Each alert stores its time and channel in `extra`, because `getPending()` returns the time only as a Java date string. `replace()` reads `getPending()`, which on Android also lists delivered alerts and survives the app restarting.
- Uses `LocalNotifications.schedule` with `schedule: { at, allowWhileIdle: true }`.
- **Android:** creates a notification channel with high importance whose sound is the web chime, bundled as `res/raw/timer_chime.wav` (a channel's sound is fixed when it is created, so changing the sound needs a new channel id). Needs the `POST_NOTIFICATIONS` permission (Android 13+) and exact alarm access. The manifest declares `USE_EXACT_ALARM`, which Android grants at install, so the user doesn't have to turn on "Alarms & reminders" (the app is sideloaded through Obtainium; the Play Store allows this permission only for alarm and calendar apps). Without exact alarm access, alerts can be several minutes late in Doze, so the app still checks it on first timer start and sends the user to the settings screen if it is missing.
- **iOS:** requests notification permission with sound. Uses the Time Sensitive interruption level so alerts get through Focus modes (needs the Time Sensitive Notifications capability in Xcode).
- **OEM battery restrictions** (Xiaomi, Oppo, Vivo, some Samsung): exact alarms usually still fire, but the settings screen links to instructions for turning off battery optimization for the app.

**WebTimerAlerts (browser / PWA)**
- Requests `Notification` permission, plays a short audio clip, and shows a notification at phase end using an in-page timer.
- Requests a Screen Wake Lock while a timer runs and re-acquires it on `visibilitychange`.
- Reconciliation (6.5) still records correct focus time if the alert was missed.

### 6.7 Key flows

**Apply routine (FR-3):** in one Dexie transaction, delete existing day tasks and their focus sessions for confirmed dates, write `DayPlan` rows, and copy each routine task into a day task with ID `date:routineTaskId`. Deletes and new rows are recorded as pending changes in the same transaction.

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
  : targetMin * clamp(daysElapsed, 0, totalDays) / totalDays   // fallback, FR-9.4: full days before today

aheadBehind = done - expected
projected   = done + todayRemaining + plannedRemaining
```

Data per user is small (thousands of rows per year), so stats are computed on demand with no caching.

### 6.8 Screens

| Screen | Purpose |
|---|---|
| **Today** (home) | Today's tasks as a timeline with progress bars; untracked tasks greyed out. Tap a task to open the timer on it; hold a task to edit or delete it (FR-4.1). Swipe left or right, or use the arrows or date picker, to view other days. The day follows the finger, with the next day beside it, and slides into place on release (or springs back after a short drag); the arrows slide the same way, and a jump further through the date picker fades the day in. On a past day, tapping a task opens its time log (FR-7.3). **Add task** adds a task to the shown day without a routine (FR-4.1); an empty day also offers **Apply routine** (or **Create a routine** if there is none). |
| **Timer** | Countdown, phase, task name, start/pause/resume/stop/skip break, **Adjust time**. Lists tracked tasks only. A small timer bar stays visible on other screens while a timer is active. |
| **Routine** | Edit the routine's tasks and labels. |
| **Apply** | Pick a date or range and apply the routine. |
| **Goals** | Goals with their progress and checklist counts; create goals. One goal: its progress, checklist, and **Edit** (FR-8.4). |
| **Statistics** | Today's progress, goal cards, cards for labels without a goal, daily focus chart with trend, time by label (7 days, 30 days, all time). |
| **Label** | One label: its goal card, today / yesterday / this week / last week / 7-day average, and daily history with trend (FR-9.10). |
| **Sign in** | Shown until the user signs in. App name and a **Sign in with Google** button. |
| **Todo** | Named todo lists with done counts; one list's items to add, tick, open and delete; one item's text and description (FR-12). |
| **Settings** | Opened from the gear on the Today screen. Timer durations, labels with their **Track time** setting, account (email, sign out, delete account), sync status and **Sync now**. |

### 6.9 Project structure

```
src/
  app/              routing, layout, providers, platform detection
  features/
    today/          timeline, task row, day task editor
    timer/          timer screen, timer bar
    routine/        routine editor, label picker
    apply/
    goals/
    statistics/
    settings/
  domain/           pure functions: time maths, timer engine, reconciliation, goal stats, validation
  platform/
    alerts/         TimerAlerts interface, web and native implementations
  db/               Dexie schema, repositories, migrations
  auth/             Google sign-in, session storage, sign-in screen
  sync/             sync engine, API client
  store/            Zustand stores
server/             Cloudflare Worker: auth, sync, D1 migrations, tests
public/             manifest, icons, alert sound
android/            Capacitor Android project (generated)
ios/                Capacitor iOS project (generated)
```

`domain/` has no React, Dexie, or Capacitor imports, so the timer and stats logic is unit tested with a fake clock.

### 6.10 Build and release

- **Web:** GitHub Actions builds with Vite and deploys to GitHub Pages. The API URL and Google client ID are build-time variables (`VITE_API_URL`, `VITE_GOOGLE_WEB_CLIENT_ID`).
- **Server:** `wrangler d1 migrations apply` then `wrangler deploy` from `server/`. Configuration (allowed origins, Google client IDs) is in `wrangler.jsonc` vars. No secrets are needed, because the server only verifies Google's public signatures.
- **Android:** `npx cap sync android`, then build an APK or AAB with Gradle. Can be done on Linux.
- **iOS:** needs Xcode on a Mac (or a macOS CI runner) and an Apple Developer account to install on devices or publish.

### 6.11 Sync

**Server storage.** The server stores every synced record as JSON in one generic table, so changing the app's record shape does not need a server migration:

```sql
CREATE TABLE users (
  id          TEXT PRIMARY KEY,           -- UUID
  google_sub  TEXT NOT NULL UNIQUE,       -- stable Google account ID
  email       TEXT NOT NULL,
  name        TEXT,
  rev         INTEGER NOT NULL DEFAULT 0, -- per-user change counter
  created_at  INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,          -- SHA-256 of the session token
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,          -- extended on use, 90 days
  last_used_at INTEGER NOT NULL
);
CREATE TABLE records (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT,                        -- JSON; NULL for tombstones
  updated_at INTEGER NOT NULL,            -- client epoch ms, for last write wins
  deleted    INTEGER NOT NULL DEFAULT 0,
  rev        INTEGER NOT NULL,            -- user's rev when this version was stored
  PRIMARY KEY (user_id, kind, id)
);
CREATE INDEX records_by_rev ON records (user_id, rev);
```

**API.** All endpoints except sign-in need `Authorization: Bearer <session token>`.

| Endpoint | Body / query | Result |
|---|---|---|
| `POST /auth/google` | `{ idToken }` | Verifies the token, creates the user on first sign-in, returns `{ token, user: { id, email, name } }` |
| `POST /auth/logout` | | Deletes the session |
| `GET /me` | | `{ user }`. Used to check the session |
| `POST /sync/push` | `{ changes: [{ kind, id, updatedAt, deleted, data }] }`, at most 200 | `{ results: [{ kind, id, applied, current? }], rev }`. `current` is the stored copy when a change was rejected |
| `GET /sync/pull` | `?since=<rev>&limit=<n>` (n at most 500) | `{ changes: [...], rev, hasMore }`, ordered by rev |
| `DELETE /account` | | Deletes the user, sessions, and records |

**Push.** For each change, in one D1 `batch()` (a single transaction):
1. `UPDATE users SET rev = rev + 1` for the user.
2. Upsert the record with the new rev, but only if `updatedAt` is newer than the stored one: `INSERT ... ON CONFLICT (user_id, kind, id) DO UPDATE ... WHERE excluded.updated_at > records.updated_at`.

An older change is not stored. The response includes the stored copy (`current`), and the client applies it immediately. Waiting for the next pull is not enough: if the device's clock went backwards, it may already have pulled past that record's rev and would never see it again. `updatedAt` values more than 5 minutes in the future (by server clock) are clamped to server time plus 5 minutes, so one device with a wrong clock cannot win every conflict forever.

**Pull.** Returns records with `rev > since`, oldest first. The client stores the highest rev it has applied as `lastRev`.

**Client sync loop.** Runs one at a time:
1. **Push:** send pending changes in batches of at most 200 changes and 900 KB, so a batch of long descriptions stays under the request limit (6.12). A pending change is read from the record's current local value, or sent as a tombstone if the record is gone. After the server accepts a batch, remove each pending change whose `updatedAt` has not changed since it was read.
2. **Pull:** request changes since `lastRev` until `hasMore` is false. For each change, compare with the local copy (or the local tombstone):
   - For push results with `current`, apply `current` the same way as a pulled change.
   - If a pending local change for the same record is newer, keep the local one.
   - Otherwise, if the remote `updatedAt` is newer than the local record or tombstone, apply it: write the record, or delete it and store a tombstone.
3. Save `lastRev`, `lastSyncedAt`, and clear `lastError`. On failure, save the error and retry later with backoff (30 s, doubling up to 5 min).

Remote changes are applied with the same Dexie transaction rules as local writes, but without creating pending changes.

**Recording changes.** Every repository write sets `updatedAt = Date.now()` and writes a `pendingChanges` row in the same Dexie transaction. Every delete removes the row, writes a tombstone, and writes a pending change with `deleted: true`. Cascading deletes (a day task's focus sessions) record a tombstone for each removed record.

**What is not synced:** the active timer, the sync state, pending changes, and tombstones. Two devices can run timers at the same time. Each device's finished focus sessions sync normally.

**Known limits:**
- Validation rules (section 7), such as no overlapping tasks, are checked on the device that makes the change. Two offline devices can create tasks that overlap after sync. The app shows them as they are.
- Last write wins uses device clocks. A device with a clock several minutes off can lose or win a conflict it should not. This is acceptable for one person's own devices.
- Tombstones are kept forever on the server in v1. They are small.
- A todo item is one record, so if its description is edited on two devices before they sync, the later edit replaces the whole of the other.

**Adding a record kind:** the server's `RECORD_KINDS` must accept it before any app sends it, so the Worker is deployed first. An older app skips records of kinds it doesn't know but still moves past them, so the Dexie version that adds a kind resets `lastRev` to 0 and pulls everything once (as version 2 did for todo lists). Applying is idempotent, so this only costs one full download.

### 6.12 Sign-in and sessions

1. The app calls `SocialLogin.login({ provider: 'google' })` and gets a Google ID token.
2. It sends the token to `POST /auth/google`.
3. The Worker verifies it with `jose` against Google's keys (`https://www.googleapis.com/oauth2/v3/certs`):
   - signature valid,
   - `iss` is `accounts.google.com` or `https://accounts.google.com`,
   - `aud` is one of the app's Google client IDs (web, and iOS),
   - `exp` has not passed.
4. The user is identified by `sub`, not email, because email can change. The email and name are stored for display only.
5. The Worker creates a session: 32 random bytes, returned once to the app, stored as a SHA-256 hash with a 90-day expiry that is extended on use.
6. The app stores the session token and profile in the `time-tracker-auth` database and opens `time-tracker-<userId>`.

The app sends the token as a Bearer header, not a cookie. This works across origins (GitHub Pages, `workers.dev`, and the Capacitor web views) without cross-site cookie rules or CSRF protection. A `401` response means the session ended: the app keeps local data and shows the sign-in screen for the same account before syncing again (FR-10.4).

**CORS.** The Worker allows only the configured origins: the GitHub Pages origin, `http://localhost:5173` for development, `https://localhost` (Capacitor Android), and `capacitor://localhost` (Capacitor iOS).

**Google Cloud setup (done once by the developer):**
- OAuth consent screen with the `openid`, `email`, and `profile` scopes.
- A **Web** client ID, with the GitHub Pages origin and `http://localhost:5173` as authorized JavaScript origins, and the app's URLs (`https://<user>.github.io/<repo>/`, `http://localhost:5173/`) as authorized redirect URIs: on the web, the plugin's Google popup redirects back to the app, which hands the ID token to the main window and closes. Used on the web and as the server audience on Android.
- An **Android** client ID for package `com.earykap.timetracker` with the SHA-1 of each signing key (debug, release, Play signing).
- An **iOS** client ID for the iOS bundle ID.

**Request limits:** request bodies over 1 MB are rejected. Each record's `data` must be at most 64 KB, `kind` must be one of the record kinds, and `id` at most 200 characters.

## 7. Validation rules

| Rule | Where |
|---|---|
| `0 <= startMin < endMin <= 1440` (a day task ending after midnight is split first, FR-4.4) | Routine and day task forms |
| No overlapping tasks in the routine or within one day | Routine and day task forms |
| Timer settings: focus 1 to 120 min, breaks 1 to 60 min, long-break interval 1 to 10 | Settings |
| `targetMin > 0`, `startDate <= endDate` | Goal form |
| No two goals for one label with overlapping ranges | Goal form |
| Label name not empty and unique | Label picker |
| Timer can only start on a day task dated today, before its slot ends; a focus stops at the slot's end | Timer |
| Timer and goals only for tracked labels | Timer, goal form |
| Time added by hand: 1 to 1440 min, on a tracked task dated today or earlier | Time log |
| Todo list name 1 to 60 characters, item 1 to 300 characters, description up to 15,000 characters and the whole item up to 60,000 bytes as JSON | Todo screens |
| A label with goals stays tracked | Settings |

## 8. Testing

- **Unit (`domain/`):** timer remaining-time maths, pause/resume, reconciliation when the app was closed during focus, during break, and across both; long-break counting; goal stats edge cases (goal not started, ended, last day, over-completion, nothing scheduled in range, days with no plan in the middle of the range, scheduled time added or removed after the goal was created).
- **Sync (`src/sync`):** pending changes recorded in the same transaction as writes; push removes only unchanged pending changes; pull applies newer remote changes, ignores older ones, respects local tombstones and newer pending changes; two simulated devices converge after applying the routine to the same day.
- **Server (`server/`, in the Workers runtime with a local D1):** ID token checks (bad signature, wrong `aud`, wrong `iss`, expired) using a test key set; session expiry and logout; push last-write-wins and future-timestamp clamping; pull paging by rev; one user cannot read or write another user's records; account deletion removes everything; CORS allows only configured origins.
- **Component:** timer controls, task switch confirmation, day task form overlap errors.
- **End-to-end (Playwright, web):** create routine, apply to a week, run a short focus session with a 1-minute setting, check the Statistics screen. Repeat with the network off. Run two browser profiles against a local Worker and check that changes made in one appear in the other.
- **Manual on real devices (required before release):**
  - Android: start a 25-minute timer, lock the screen, and confirm the alert rings on time. Repeat with the device forced into Doze (`adb shell dumpsys deviceidle force-idle`), with the app swiped away, and on at least one Xiaomi or Samsung phone.
  - iOS: same, with the app swiped away, in a Focus mode, and in silent mode.

## 9. Future

- Server push for web reminders (Cloudflare Worker + Durable Object alarm), if browser alerts prove insufficient.
- iOS AlarmKit (iOS 26+) so alerts ring through silent mode.
- Pruning old tombstones on the server.
- Real-time sync (for example, WebSockets through a Durable Object per user).

## 10. Decisions

| Question | Decision |
|---|---|
| iOS silent mode | Vibrate-only is accepted for v1. AlarmKit is deferred (FR-6.2, section 9). |
| Break auto-start | The break starts automatically when focus ends. The next focus waits for the user to tap start (FR-5.7). |
| Expected pace | Based on scheduled hours for the label, with a calendar-day fallback when nothing is scheduled (FR-9, FR-9.4). |
| Timer across midnight | Credited in full to the day the session started (FR-5.12). |
| Backup and moving data between devices | Cloud sync replaces the planned JSON export/import (FR-11). |
| Goal checklists | An item points straight at its goal, with no list record between them, so two offline devices can't create two lists for one goal, and older app versions don't show checklists in the Todo tab (FR-8.4). |
| Description format | Stored as HTML. It is only ever shown by loading it into the editor, which drops anything outside its own formatting (scripts, styles, event handlers), so a stored description can't run code (FR-12.6). |
| Backend | Cloudflare Workers with D1 (SQLite), one database with a `user_id` on every row (6.11). |
| Sign-in | Google only. The app cannot be used without an account (FR-10.1). |
| Conflicts | Last write wins per record, by device clock, with future timestamps clamped (6.11). |
| Data saved before accounts existed | Not migrated. The app was not released, so the old local database is left unused (6.3). |

No open questions remain.
