# Time Tracker: Requirements and High-Level Design

Status: Draft v0.5
Date: 2026-12-18

## 1. Overview

A time-blocking app, similar to TimeTune, with a built-in Pomodoro timer. The user plans each day as time blocks and tracks progress on each task only by running a Pomodoro timer on it. Goals set a target number of focus hours, each task says which goal it is for, and the goal shows whether the user is ahead or behind.

The app also tries to account for the whole day. Time that has passed with no task on it is **unknown**, and the user fills it in afterwards. On Android, the night's sleep is suggested from when the phone was locked (FR-13).

The app is one React web codebase shipped two ways:

- **Web (PWA):** runs in any modern browser, installable, works offline. Hosted on GitHub Pages.
- **Android and iOS (Capacitor):** the same web code wrapped as native apps, so the Pomodoro alert can ring with the screen off.

Every user signs in with Google. Data is stored on the device first, so the app works offline, and syncs through a Cloudflare Worker backed by a D1 (SQLite) database, so the same account sees the same data on the web, Android, and iOS.

### Why mobile needs Capacitor

The main use case is: start a 25-minute focus session, lock the phone, do the task, and have the phone ring when the session ends. Browsers pause JavaScript when the screen is off or the app is in the background (iOS stops it almost immediately), and they have no API to schedule a local notification for a later time. A PWA cannot meet this requirement on phones. Capacitor's local notifications are scheduled with the operating system at timer start, so they fire offline with the screen off and the app closed.

## 2. Glossary

| Term | Meaning |
|---|---|
| **Task** | A time block on a specific date: start time, end time, a label, and if the user likes a name and a goal. Also called a day task. |
| **Label** | A category such as `learn_french`. Stats are grouped by label. |
| **Everyday label** | One of the six that are built in: Sleep, Eat, Chill, Clean, Travel and Workout (FR-2.6). A task with any other label is **tracked**. |
| **Unknown time** | Time that has passed with no task on it (FR-13.1). |
| **Focus session** | A recorded period of focus time on one day task, from the timer or set by hand (FR-2.8, FR-7.3). The only source of progress. |
| **Active timer** | The single Pomodoro timer currently running, paused, or on a break. |
| **Goal** | A named target focus duration within a date range, e.g. Pass French B1: 10 hours, 1 to 31 Dec. Tasks are put towards it one by one (FR-8.3). |
| **Account** | A user identified by their Google account (the ID token's `sub` claim). |
| **Session token** | A random token the Worker issues after sign-in. The app sends it with every API request. |
| **Synced record** | Any stored item that syncs: label, day task, focus session, goal, timer settings, todo list, todo item. |
| **Tombstone** | A record marked as deleted, kept so other devices learn about the delete. |
| **Pending change** | A local change not yet accepted by the server. |

## 3. Functional requirements

### FR-1 Routine

(Removed: a routine was a template of tasks for one day, applied to dates. Days are planned by hand. When the app updates, its database drops the routine and day plan tables and any of their changes not yet synced; the server deletes their records and no longer accepts them.)

### FR-2 Tasks and labels

- FR-2.1 A task has `start` and `end` times (HH:mm, local time) and exactly one label. It can have a name (up to 60 characters) and a goal (FR-8.3). Without a name it goes by its label's; a name that is the same as its label's isn't kept as one. On the day, a name is followed by the label's.
- FR-2.2 `end` must be after `start` on the same day. Tasks crossing midnight are not supported in v1.
- FR-2.3 Tasks within one day must not overlap.
- FR-2.4 The user picks an existing label, one of the everyday ones, which are always there (FR-2.6), or creates one inline. A label has a unique name (case-insensitive) and a color.
- FR-2.5 Labels cannot be renamed or deleted in v1. (Label IDs are derived from the name, 6.3.)
- FR-2.6 **Everyday labels.** Six labels are built in, for time that's spent but not worked at: **Sleep**, **Eat**, **Chill**, **Clean**, **Travel** and **Workout**. Their tasks count as time in the day split and on Statistics, for the whole slot, once it has passed, with nothing to mark. They have no timer, tick or percentage, and count towards no goal, focus figure, streak, milestone or best week. They appear on the day greyed out, and under **Everyday** in the label list. Every other label is tracked: what is done of its tasks (FR-2.8) defines all of those, with or without the timer (FR-2.7). Changing a task to an everyday label drops what was set by hand, and is refused while it has focus from the timer or with a note, or a running timer. A label the user already had with one of these names becomes the built-in one, and keeps its color and tasks.
- FR-2.7 **Track time.** A checkbox on each task, on unless turned off, that says whether it has the timer. With it off, the task isn't offered on the Timer screen and has no start button; how much was done is set with a slider (FR-2.8). Either way what was done counts the same: towards goals, focus, streaks, milestones and Statistics. An everyday label (FR-2.6) has neither, so the form doesn't ask. Turning it on or off keeps what was done; it can't be turned off while the timer is on the task. A name used before brings its setting along (FR-4.5). Tasks it was off for before everyday labels existed stay as they were: their percentage counts as time but not as focus, until Track time is turned on or they get another label; what was done of them then stays done. (Before that it was a setting on each label, which is still copied onto its tasks when an app that old syncs.)
- FR-2.8 **How much was done.** Tapping a task with Track time off (FR-2.7), today or on a past day, opens a sheet with a slider for how much of it was done, from 0 to 100% in steps of 5, saved on letting go. Its row shows the percentage with a bar; a task with the timer shows its time instead ("41m of 45m"). At the end of every tracked task's row is a round tick that sets it to 100% in one tap. Both the slider and the tick are focus added by hand (FR-7.3), on top of what the timer recorded, so there is one figure for the timer, goals, streaks and Statistics. They never go below the timer's time, or time added with a note: unticking goes back to that. The task scheduled now has its start button in place of the tick until it's done, if it has the timer; while the timer is on a task, it has neither. The tick shows on today and past days, not on days to come.

### FR-3 Applying the routine to days

(Removed with routines, FR-1.)

### FR-4 Editing a single day

- FR-4.1 The user can add, edit (name, times, label, goal, Track time), and delete day tasks on one date. On Today, holding a task (long-press, or right-click with a mouse) opens it for editing; tapping still opens the timer, the time log, or the slider (FR-2.8). The task scheduled now, if it has the timer, has a start button that starts focus on it in one tap.
- FR-4.2 Deleting a day task that has focus sessions asks for confirmation and deletes those sessions.
- FR-4.3 Changing a day task's label or goal moves its focus time to the new one.
- FR-4.4 A day task whose end time is before its start time runs past midnight. It is saved as two day tasks with the same name, label, goal and Track time: the start time to 24:00 on that date, and 00:00 to the end time on the next date. Both are saved or neither is (for example, when the part after midnight overlaps a task). An end time of 00:00 means midnight.
- FR-4.5 **Names used before.** The form starts with the name, which suggests up to 5 earlier ones as it is typed, those that start with the text first, and before that the latest ones. A task without a name is suggested by its label's. Picking one fills in the label, Track time (FR-2.7) and the goal of the latest task with that name; the goal only if it can still be used that day (FR-8.3). Typing the whole name does the same, unless the label, goal or Track time was already chosen. Times aren't filled in. The names come from the latest 1000 tasks.

### FR-5 Pomodoro timer

- FR-5.1 Progress on a task is recorded through the Pomodoro timer. What was done without the timer is set by hand (FR-2.8, FR-7.3).
- FR-5.2 Timer durations are configured globally in Settings:

  | Setting | Default |
  |---|---|
  | Focus length | 25 min |
  | Short break | 5 min |
  | Long break | 15 min |
  | Focus sessions before a long break | 4 |

- FR-5.3 The timer can run outside the task's scheduled slot only before it: it can start early, but stops at the slot's end (FR-5.13). It tracks one of **today's** day tasks that has Track time on (FR-2.7).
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
- FR-5.14 **Finishing a session.** A dot for each focus session up to the long break sits under the countdown: filled when done, outlined while under way. When a focus runs to its end, its ring closes and pulses, and its dot pops in. As the phone is usually locked at that moment, this plays the first time the Timer screen shows the break after it, once. Stopping a focus part way shows nothing. With the system's reduced motion setting on, the dot just fills in.

### FR-6 Alerts

- FR-6.1 **Android and iOS apps:** when focus or a break ends, the phone plays a notification sound and shows a notification, even if the screen is off, the app is closed, and there is no network.
- FR-6.2 On iOS, the sound follows the ring/silent switch. In silent mode the phone vibrates only. This is accepted for v1. AlarmKit is deferred (section 9).
- FR-6.3 **Web:** alerts play a sound (with a vibration, where the browser can) and show a browser notification while the app is open. The web version keeps the screen on during a timer (Screen Wake Lock) where supported. Alerts with the screen off or the tab closed are not guaranteed in the browser, and the app tells the user this the first time they start a timer on the web.
- FR-6.4 Alert sound: the system default notification sound in the apps. On the web, a built-in chime of three rising notes played twice (about 2 seconds). Browsers only play sound that a tap unlocked, so the chime is unlocked when the user taps Start focus or Resume, and, because a reload forgets that tap while a timer may still be running, on the first tap or key press anywhere after the page loads.
- FR-6.5 **Sound on/off and Test sound** in Settings. The choice is per device (stored on the device, not synced) and on by default. With sound off, alerts still show as notifications: silent in the browser, and on Android through a separate low-importance channel (no sound or banner). Test sound plays the alert now: the chime on the web, a test notification in the apps, shown at once rather than scheduled (Android can deliver an alarm set a second ahead several seconds late).

### FR-7 Progress and over-completion

- FR-7.1 A day task's progress is the sum of its focus sessions.
- FR-7.2 Progress can exceed the task's scheduled length (by starting early, or with time added by hand). It is shown as, for example, "1h 20m of 1h (133%)".
- FR-7.3 **Adjusting time.** For a task with Track time on (FR-2.7), dated today or earlier, the user can open its time log, which lists the task's focus sessions. There they can add minutes that the timer missed (1 to 1440 per entry, saved as a session marked "added by hand") and remove a wrong session, from the timer or added by hand. Future days cannot be adjusted. The time log opens from a task on a past day (Today screen, earlier date) and from **Adjust time** on the Timer screen.

- FR-7.4 **Session notes.** Any focus session can have a one-line note (up to 200 characters), such as "finished chapter 3". Notes are added, edited and cleared in the time log, as an optional field when adding time by hand, and on the Timer screen during the break for the session that just ended. Notes sync with the session.

### FR-8 Goals

- FR-8.1 A Goals screen lets the user create, edit, complete (FR-8.6), and delete goals. Each goal has an edit button there, and **Edit** on its page.
- FR-8.2 A goal has a name (1 to 60 characters), one or more labels (existing ones, or new ones created inline, FR-2.4; never everyday ones, FR-2.6), a start date, and an end date, all of which can be edited. Its labels only describe it, so any number of goals can share one, at the same time too. The first label chosen gives the goal its color. A goal from before goals had names goes by its label's name until it is given one. Its target duration isn't entered: it is the total of the hours on its checklist (FR-8.4), done or not. An item with sub-items counts as their total, in place of its own hours. Every item needs hours (decimals allowed, at least a minute, up to 1000), given when it is added and editable on its page. Goals do not repeat. After creating a goal, its page opens to fill in the checklist; until it has one, it shows "No checklist yet" and no pace. A goal from before items had hours keeps the target it was given until every item has hours; items without them show **Set hours**.
- FR-8.3 **Which tasks count.** Each task says which goal it is for, if any, whatever its label. The task form offers the goals that are open and run on the task's day, and keeps the one a task has if that is over; with no goals to offer, or an everyday label (FR-2.6), it doesn't ask. Deleting a goal leaves its tasks, which are then for none. Before this, a goal counted all the time on its labels between its dates, and goals couldn't share a label at the same time; the tasks each goal counted are given its id once, when the app updates.
- FR-8.4 **Checklist.** Tapping a goal opens its page: its progress, and a checklist of what to get done. Items work as in a todo list, with descriptions (FR-12.2, FR-12.3, FR-12.6), but appear only under their goal, not in the Todo tab. The Goals screen shows how many are done ("3 of 8 done"). Ticking items does not change the goal's pace, which is based on time only. There is no **Clear done**, because done items are part of the goal's target.
  - **Sub-items.** Each item can hold sub-items, one level deep, each with its own hours. They sit indented under their item, added with its **+** button, and are also listed on the item's page, which adds them too. An item with sub-items shows their total hours. Ticking an item ticks all its sub-items, and unticking it unticks them. An item is ticked once all its sub-items are, and unticked when one is unticked or added. Deleting an item deletes its sub-items, and asks first. The Goals screen counts items only, not sub-items. A sub-item's page goes back to its item.
- FR-8.5 Deleting a goal deletes its checklist, and asks for confirmation if there is one.
- FR-8.6 **Completing.** **Complete** on a goal's page marks it complete as of that day, whatever its progress, and **Reopen** undoes it. A completed goal moves to its own section at the end of the Goals screen, shows "Completed 19 Dec" in place of its pace, counts focus time up to and including the day it was completed, and no longer shows on its labels' pages.
- FR-8.7 **Finishing.** On completing a goal (FR-8.6) or ticking the last item of a checklist (FR-12.7), a ring closes around a tick in the middle of the screen in the label's color (for a goal, its first label's), pulses and fades, in 1.5 seconds. It plays only for the user's own tap, not when a completed goal is opened or synced, nor on reopening, and nothing waits for it. With the system's reduced motion setting on, it isn't shown.

### FR-9 Statistics

For each active goal (today is in its range, and it isn't completed):

| Metric | Definition |
|---|---|
| **Done** | Sum of focus session minutes on the goal's day tasks (FR-8.3), dated within the goal range, up to today (or the day the goal was completed, FR-8.6). |
| **Target** | The total hours of the goal's checklist (FR-8.2). |
| **Scheduled to date** | Scheduled minutes of its day tasks from the goal's start date up to now: earlier days in full, and today's tasks that have ended (FR-9.5). |
| **Scheduled total** | Scheduled minutes of its day tasks across the whole goal range. |
| **Expected by today** | `target × scheduled to date / scheduled total`. The goal is spread over the days that actually have tasks for it, so days off don't count against the user. |
| **Ahead / behind** | `done − expected by today`. Positive is ahead. |

The goal card shows only **Done** of **Target** with a percentage and **Ahead / behind** ("2h behind", "On track"). The other values are used to work these out and are not shown. The app keeps its text short: no warnings or explanations of how pace is worked out.

Example: goal 10h, 1 to 10 Dec. French is scheduled 2h on 6 of those days (12h total), and 3 of those blocks have ended by now (6h). Expected by today is `10 × 6 / 12 = 5h`. With 4h done, the user is 1h behind.

Rules for "expected by today":

- FR-9.4 If **scheduled total is 0** (no tasks for this goal in the range), expected falls back to an even spread over calendar days: `target × days elapsed / total days`. Only full days count as elapsed: today isn't expected until it is over, so a new goal never says "behind" on its first day.
- FR-9.5 A task of today counts toward "scheduled to date" only once its end time has passed. Before then it isn't expected yet, so the card never says "behind" for a block that is still to come. If the user skips the block, they are behind from its end time.
- FR-9.6 The value is recalculated whenever a day is edited, a focus session is saved, and as the time of day passes the end of a task. Adding or removing scheduled time changes the expected value for the whole goal.

Also:

- FR-9.1 **The day so far**, at the top of Today: a thin bar of the day's split (FR-9.11), counting every task that was done and unknown time (striped), with the rest of today left empty, and under it the split as a list, always shown, also on a day with no tasks once it has started. Focus against a task's time shows on the task itself (FR-7.2).
- FR-9.2 **Statistics** shows one period at a time: a week (from Monday), a month or a year, with arrows to the ones before and after, back to the first day with anything on it. It opens on this week. Everything on the screen is for that period, and so is a label's page opened from it. Days before the first one with anything on it aren't counted. Goals aren't shown: the Goals tab has them.
- FR-9.3 (Removed: a warning when the plan falls short of the target, with the extra time a day to close the gap. "Ahead / behind" says enough.)
- FR-9.8 **All time**, first on Statistics, counted as in the day split (FR-9.11), over the period:
  - A map: a column for each day, midnight at the top, with what was done at its time of day in its label's color, and unknown time left plain. Tapping a day opens it on Today. A year has a column for each month instead, stacked as its average day; tapping one opens the month.
  - A table, which is also the map's key: each label's total, its average a day, and how far that is from the period before's, longest first, then Unknown. The first 8 labels show, with **Show all** for the rest.
  - Averages are over the days that are over, so today doesn't pull them down. A period still going is compared with the same days of the one before; a finished one with all of it. There is no change to show until the period before was recorded in full. Changes are plain figures, with no color for better or worse.
- FR-9.9 **Focus:** for the period, focus time against what tracked tasks had planned up to now, the average a day and its change (as in FR-9.8), a bar for each day (or each month of a year), and each label's focus against its plan. Under it, focus by hour of the day, naming the busiest 3 hours; time added by hand has no time of day, so it's left out there. Pointing at a bar, or tapping it, shows its time. Not shown when nothing tracked was planned or done.
- FR-9.10 **Label page:** every label in the table (FR-9.8), and each label on a goal's page, opens the label's page. It shows the card of each active goal with the label, which opens the goal, or its next milestone (FR-9.13) if there is none, then for the chosen period (FR-9.2) the label's total, average and change, its map, and its focus (FR-9.9). A label whose time isn't tracked has bars of its time instead of focus.
- FR-9.11 **Day split:** where one day's time went, on Today (FR-9.1) for the day shown. Each minute that has passed counts once: a task's time is its label's, and the rest is unknown (FR-13.1). A task counts only if it was done, and then for its whole slot: it has focus time, from the timer or set by hand (FR-2.8), or the timer is on it now; one with an everyday label always was (FR-2.6). Apps are never a part of their own: they explain unknown time on the Unknown time screen (FR-14.3). The list: each part's swatch, name and time, longest first, at most 6 named and the rest as Other, then Unknown, which opens the Unknown time screen (FR-13.3). Today fills in as it goes.
- FR-9.12 **Streaks.** A label's streak is the number of days in a row it was done (as in FR-9.11), of the days it was planned. A day with nothing planned for the label doesn't break it, so a rest day costs nothing, nor does it add to it; a past day where it was planned and none of it was done ends it. Today adds to it once any of it is done, and can't end it until it's over. It shows as a flame and "12 days", from 2 days, never for an everyday label (FR-2.6), on active goals (the Goals screen and the goal's card), where the goal's tasks count together, whatever their labels, on the label's page, and under the label's name in Statistics' table when the period includes today. Nothing is said when a streak ends or is about to.
- FR-9.13 **Hour milestones.** On its page, a label with no active goal shows all that was done of it so far against the next milestone, with a bar: "47h / 50h". Milestones are 10h, 25h and 50h, then 100h, 250h, 500h, and so on. What was done is its focus (FR-2.8), as for a goal, not the whole of its tasks' slots. A goal has its own target, so its card shows instead.
- FR-9.14 **Best week.** The week (from Monday) with the most done of a label is marked "Best week" when that week is shown: after its name in Statistics' focus by label, and by its focus on its page. A week earns it by beating one before it, so a label's first week never has it, and this week has it as soon as it goes past the record.

### FR-10 Accounts and sign-in

- FR-10.1 The app requires a Google account. Until the user signs in, it shows only the sign-in screen. There is no anonymous or local-only mode.
- FR-10.2 Sign-in uses Google only: Google Identity Services on the web, and the native Google sign-in on Android and iOS.
- FR-10.3 The first sign-in on a device needs a network connection. After that, the app opens and works offline (NFR-1).
- FR-10.4 The user stays signed in until they sign out or the session expires (90 days without use). When the session expires, the app keeps working on local data and asks the user to sign in again before syncing.
- FR-10.5 Settings shows the signed-in email, a **Sign out** button, and a **Delete account** button.
- FR-10.6 **Sign out** removes the account's data from the device. If there are pending changes that cannot be uploaded (for example, offline), the app says how many will be lost and asks for confirmation.
- FR-10.7 **Delete account** asks for confirmation, then deletes all of the user's data on the server and on the device.
- FR-10.8 Signing in with a different Google account on the same device shows only that account's data.
- FR-10.9 **Clear data** in Settings asks for confirmation, then removes everything except the timer settings from every device. It needs a connection. Other devices clear at their next sync (FR-11.3). Anything a device hasn't uploaded by then is removed too, even if it was added after the clear.

### FR-11 Sync

- FR-11.1 All synced records sync between every device signed in to the same account. The active timer does not sync: it stays on the device where it runs (HLD 6.11).
- FR-11.2 Every change is saved locally first. Syncing happens in the background and never blocks the UI.
- FR-11.3 Sync runs when the app starts, when it returns to the foreground, when the network comes back, a few seconds after any local change, and every 5 minutes while the app is open.
- FR-11.4 If two devices change the same record, the change made last (by device clock) wins for the whole record.
- FR-11.5 Deletes sync. A record deleted on one device is deleted on the others.
- FR-11.6 Creating a label with the same name on two devices gives one label.
- FR-11.7 Settings shows the sync status: last synced time, number of pending changes, and an error message if the last sync failed. A **Sync now** button runs a sync immediately.

### FR-12 Todo lists

Todo lists are separate from the plan: they have nothing to do with tasks, labels, the timer, goals or statistics. A goal's checklist (FR-8.4) uses the same kind of items but is not a todo list.

- FR-12.1 The user can create, rename and delete any number of named lists (name 1 to 60 characters). Deleting a list asks for confirmation and deletes its items.
- FR-12.2 A list holds items: one line of text each (1 to 300 characters) with a done checkbox. The user can add, tick and untick, open, and delete items. Deleting items that have a description (FR-12.6), one by one or with **Clear done**, asks for confirmation.
- FR-12.3 Open items are shown oldest first, then done items, most recently ticked first, struck through. **Clear done** deletes the list's done items.
- FR-12.4 Lists and items sync like every other record (FR-11).
- FR-12.5 Todo lists are the **Checklist** tab in the bottom bar, which reads Today, Stats, Checklist, Goals (Routine was removed, FR-1). Settings moved out of the bar to a gear button on the Today screen.
- FR-12.6 **Descriptions.** Tapping an item opens its page, where its text can be edited and a description added: up to 15,000 characters, with bold, italic, strikethrough, headings, bullet and numbered lists, links, and code blocks. The toolbar also has undo and redo, for what was typed since the page was opened; a change synced from another device can't be undone. Both save as they are typed. A description can also be written while adding an item, in a box under **Add an item**; it is saved with the item. While typing on a touch screen, the formatting toolbar sits above the keyboard in place of the tab bar. Items with a description show an icon in their list. Images are not supported, because a synced record can be at most 64 KB (6.12).
- FR-12.7 **Completing a checklist.** A list is complete once it has items and every one is ticked, as of the day the last was ticked. Unticking or adding an item opens it again. There is no button for it. Completed lists move to their own section at the end of the Checklist tab, with "Completed 19 Dec". A goal's checklist (FR-8.4) works the same way: the Goals screen then shows "checklist done" in place of its counts. It is separate from completing the goal (FR-8.6), and changes neither the goal's target nor its pace. (Before, a **Complete checklist** button marked a list complete whatever was unticked; a list it marked shows as open again until all its items are ticked.)

### FR-13 Unknown time

The aim is to account for the whole day: what happened in the time no task covers. Most of it is everyday time (FR-2.6); filled in with another label, it counts as done.

- FR-13.1 **Unknown time** is time that has passed with no task on it, or only a task that wasn't done (FR-9.11): on a past day, the whole day; today, up to now; a future day has none. Stretches under 15 minutes are changeovers between tasks and don't count.
- FR-13.2 Today's timeline covers the whole day, 00:00 to 24:00: time with no task that has passed is shown before the first task and after the last as well as between tasks, as its length on a dashed line ("2h"); today, the stretch the current time falls in is split there. Time with no task still to come isn't shown: the tasks' times already say what's free. Tapping unknown time opens the form to add time, with its times. Nothing else marks it out: no icons or prompts on the timeline.
- FR-13.3 **Unknown time screen.** Opened from Unknown in the day split on Today (FR-9.1). The screen shows the day's unknown total and the day up to now: its tasks (tap to edit; one that wasn't done says "0m of 1h", and its time is in the total) and each stretch with no task as a striped card with its length (tap to fill it in, as in FR-13.2). Tasks still to come today are left out. The word "unknown" is kept to the screen's title and the split: gaps and cards say only how long they are.
- FR-13.4 Filled-in time says what happened, so it counts as done: nothing more with an everyday label (FR-2.6), and with any other, as focus set by hand for what has passed of it (FR-2.8). A filled-in stretch that runs past midnight is split like any task (FR-4.4).
- FR-13.5 **Sleep (Android).** With **Track sleep** on (FR-14.2), the Unknown time screen suggests the sleep of the night that ended on that day, as a card: "Sleep 23:40–06:55 · 7h 15m". **Add** saves it at once with the label **Sleep** (FR-2.6), split at midnight. Tapping the card opens it in the task form to change first. The sleep is the longest stretch the phone wasn't used that is 3 hours or more and starts between 18:00 the evening before and 12:00:
  - The phone is in use while its screen is on and unlocked. A screen lit over the lock screen, by a notification or an alarm, isn't use. On a phone with no lock screen, the screen being on is use.
  - Uses less than 10 minutes apart count as one. A use of 10 minutes or less, with an hour or more unused either side, doesn't break the stretch (checking the time in the night). Nor do several uses within an hour that come to 10 minutes or less in all, with an hour and a half or more unused either side.
  - A stretch still going (the phone not used since) doesn't count.
  - The times round to 5 minutes. Any part a task already covers, on either day, is left out, keeping the longest part left; under an hour left means no suggestion. So once the night is filled in, the card goes.
- FR-13.6 Reading when the phone was locked needs **Usage access**, a permission the user turns on in Android settings. Until then, the card says "Needs Usage access." with **Allow**, which opens that setting; the screen checks again when the user comes back. The lock times are read on the device when the screen opens and are never stored or synced; only a saved task is. The web and iOS apps show no sleep card.
- FR-13.7 (Later: guesses from what the user usually does at that time, shown only on the Unknown time screen.)
- FR-13.8 **Rings in the calendar.** In the calendar opened from Today's heading, each day has a ring for how much of its 24 hours is accounted for, that is, not unknown (FR-13.1). From 90% the day counts as full: the ring is closed and the day tinted. Today's ring grows as the day goes. A day where nothing was done has no ring, nor has one still to come. The calendars in forms have no rings.

### FR-14 Time in apps (Android)

When apps were on screen, such as Reddit or YouTube, to explain unknown time. App time is shown only within unknown time, as stretches with their times, never as totals per app or under a task. It is shown plainly, "YouTube 14:05–14:40", with no judgment: the time may have been research as easily as a break.

- FR-14.1 An app is on screen from one of its screens coming to the front until none of them is. One app is in front at a time, so another app coming to the front ends it, and the screen turning off does too. Moves between an app's own screens less than a minute apart count as one stretch. Apps used in a browser count as the browser.
- FR-14.2 **Settings → Phone** (Android only) has two switches, both off until the user turns them on: **Track sleep** (FR-13.5) and **Track apps**. With Track apps on, the user picks **All apps** (every app with an icon, except this one and the home screen) or **Selected apps**, ticked in a list of the phone's apps, most used in the last 7 days first, with that time. Both need Usage access (FR-13.6): turning one on without it opens the setting, and the section offers **Allow** until it's on. The choices are per device, not synced.
- FR-14.3 **Unknown time screen.** Unknown time that was mostly one tracked app shows as that app: its uses joined across gaps under 5 minutes, rounded to 5 minutes, at least 15 minutes long, the longer kept where two overlap. The rest stays unknown. **Add** saves it at once as **Chill** (FR-2.6); tapping the card opens it in the task form first, to pick another label.
- FR-14.4 (Removed: Unknown on Stats → Day opening to the day's app stretches. The day split moved to Today, and the Unknown time screen already shows them, FR-14.3.) Nothing about apps is kept by the app: it's read from Android, which keeps about a week, so older days have none.

### FR-15 Appearance

- FR-15.1 **Accent color** in Settings: indigo (the default), blue, teal, green, orange, pink or graphite, picked from a row of dots and applied at once. Each has a light and a dark shade, following the device's theme. It colors buttons, the active tab, switches and anything without a label; labels keep their own colors. The choice is per device, not synced.

## 4. Non-functional requirements

- NFR-1 **Offline:** after the first sign-in, every feature except sign-in, clearing all data and account deletion works with no network. Changes sync when the network returns.
- NFR-2 **Alert timing (mobile):** the focus-end alert fires within 5 seconds of the scheduled time with the screen off, on a device that has granted the required permissions.
- NFR-3 **Timer accuracy:** recorded focus time is computed from timestamps, never from counting ticks, so it stays correct when the app is paused or killed by the OS.
- NFR-4 **Platforms:** Android 10+, iOS 16+, and the latest two versions of Chrome, Safari, Firefox, and Edge.
- NFR-5 **Responsive:** mobile first, usable from 360px wide up to desktop.
- NFR-6 **Performance:** first load under 3 seconds on a mid-range phone. Interactions under 100 ms.
- NFR-7 **Storage durability:** the web version calls `navigator.storage.persist()` on first run.
- NFR-8 **Privacy:** the user's data is stored on the device and in Cloudflare D1, linked to their Google account ID and email. It is used only to sync the user's own devices. No analytics, no sharing. On Android, with the user's choice, the times the phone was locked and unlocked and when apps were on screen are read on the device. Neither is stored or sent anywhere (FR-13.6, FR-14.4). Deleting the account deletes the server copy (FR-10.7).
- NFR-10 **Security:** the server verifies every Google ID token's signature, issuer, audience, and expiry. Session tokens are random and stored only as SHA-256 hashes. Every database query is scoped to the user from the session, never to an ID sent by the client.
- NFR-11 **Sync cost:** stays within the Cloudflare Workers free plan for a single user (each sync request uses at most a few D1 queries, using `batch()`).
- NFR-9 **Accessibility:** all timer controls work with a keyboard and screen reader. The remaining time is announced at phase changes, not every second.

## 5. Out of scope for v1

- Tasks that cross midnight
- Repeating goals
- Logging time for a label that is not in that day's plan
- Marking time done on a day that hasn't started (FR-2.8, FR-7.3)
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
│  Domain services: day tasks, timer engine, goal stats                        │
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
                         - POST /sync/clear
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
| Charts | Plain HTML and CSS | A few kinds of bars; a chart library was the largest part of the app |
| Calendar | `react-day-picker` | The date picker, styled like the app (the web view's own picker isn't). Task times use the app's own clock dial |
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
  updatedAt: number;
}

interface DayTask {
  id: string;              // UUID (tasks once copied from a routine: date + ":" + routine task id)
  date: string;
  name?: string;           // absent when it goes by its label's (FR-2.1)
  labelId: string;
  goalId?: string;         // FR-8.3: the goal it's for, which may have been deleted since
  startMin: number;
  endMin: number;
  noTimer?: boolean;       // FR-2.7: true when Track time is off; absent when on, and with an everyday label
  tracked?: boolean;       // false with an everyday label (FR-2.6), and on old untracked tasks (FR-2.7)
  done?: boolean;          // always true with an everyday label; else FR-2.7: done, wholly or partly
  donePct?: number;        // FR-2.7: 1 to 99, how much was done; absent when all or none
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
  name?: string;           // absent on goals from before they had names (FR-8.2)
  labelId: string;         // the first label, which gives the color
  otherLabelIds?: string[]; // the rest; apart, so an app from before there could be several still reads the first
  tasksLinked?: boolean;   // its tasks have its id (FR-8.3); absent until the app has done that for a goal from before
  targetMin?: number;      // only on goals from before items had hours (FR-8.2)
  startDate: string;       // inclusive
  endDate: string;         // inclusive
  completedOn?: string;    // FR-8.6: the day it was marked complete; absent while open
  checklistCompletedOn?: string; // FR-12.7: the day its last item was ticked; absent while any is open
  updatedAt: number;
}

interface TodoList {       // FR-12
  id: string;              // UUID
  name: string;
  createdAt: number;       // epoch ms; lists are shown oldest first
  completedOn?: string;    // FR-12.7: the day its last item was ticked; absent while any is open
  updatedAt: number;
}

interface TodoItem {       // FR-12
  id: string;              // UUID
  listId: string;          // a TodoList's id, or a Goal's id for its checklist (FR-8.4)
  parentId?: string;       // FR-8.4: the item it is a sub-item of, in the same checklist; one level deep
  text: string;
  description?: string;    // FR-12.6: the editor's HTML; absent when empty
  durationMin?: number;    // FR-8.2: on every item of a goal's checklist; absent on todo lists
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
interface SyncState     { lastRev: number; lastSyncedAt: number | null; lastError: string | null; clearedRev?: number }
type RecordKind = 'label' | 'dayTask' | 'focusSession' | 'goal' | 'settings' | 'todoList' | 'todoItem';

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
| `dayTasks` | `id` | `date`, `[labelId+date]`, `[goalId+date]` |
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

**Why label IDs are derived instead of random (FR-11.6):** two offline devices that create the same label must produce the same record. Otherwise sync would merge them into duplicates. Labels use their lower-cased name; they cannot be renamed in v1, so a name-based ID is stable.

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

**Goal stats (FR-9):** for each goal, query `dayTasks` by `[goalId+date]` between `[goalId, startDate]` and `[goalId, endDate]`, then `focusSessions` by `dayTaskId` for those tasks:

```ts
targetMin        = Σ durationMin     over the goal's checklist   // FR-8.2
len(t)           = t.endMin - t.startMin
done             = Σ focusSec / 60   over sessions  with date <= today
scheduledToDate  = Σ len(t)          over day tasks with date <= today
scheduledTotal   = Σ len(t)          over all day tasks in the range

expected = scheduledTotal > 0
  ? targetMin * scheduledToDate / scheduledTotal
  : targetMin * clamp(daysElapsed, 0, totalDays) / totalDays   // fallback, FR-9.4: full days before today

aheadBehind = done - expected
```

Data per user is small (thousands of rows per year), so stats are computed on demand with no caching.

### 6.8 Screens

| Screen | Purpose |
|---|---|
| **Today** (home) | The day so far as a split bar with the split as a list under it (FR-9.1), then its tasks as a timeline: start and end times beside each task, free time between tasks, how much of each was done, and a tick for all of it (FR-2.8); everyday time greyed out, with neither (FR-2.6). The task scheduled now is outlined and has a start button (FR-4.1). Tap a task to open the timer on it, or with Track time off, the slider for how much was done (FR-2.8); hold a task to edit or delete it (FR-4.1). The timeline covers the whole day: free time that has passed shows as its length on a dashed line and can be tapped to add a task there, and Unknown in the split list opens the Unknown time screen (FR-13). Swipe left or right, or use the arrows, to view other days; the date in the heading opens a date picker, and **Today** returns to today. The day follows the finger, with the next day beside it, and slides into place on release (or springs back after a short drag); the arrows slide the same way, and a jump further through the date picker fades the day in. On a past day, tapping a task opens its time log (FR-7.3) or its slider. **Add** adds time to the shown day (FR-4.1). |
| **Unknown time** | Opened from Today for today or a past day. The day's unknown total, on Android the night's sleep to add, and the day so far: tasks (tap to edit), and unknown time as cards to fill in, or as an app's stretch to add (FR-13.3, FR-13.5, FR-14.3). |
| **Timer** | A full-screen focus mode without the tab bar: the task as the title (tap it to pick another with Track time on), countdown, phase, focus so far against the task's time, **Adjust time**, one main button (start, pause, resume or skip break) and **Stop**. A small timer bar, with a pause button and a line showing the phase's progress, stays visible on other screens while a timer is active. |
| **Goals** | Goals with their progress and checklist counts; create and edit goals. One goal: its progress, its checklist with each item's hours, **Edit**, and **Complete** or **Reopen** (FR-8.4, FR-8.6). |
| **Statistics** | One week, month or year: a map of its days by time of day, a table of time by label, then focus against plan, by day, by label and by hour (FR-9.2, FR-9.8, FR-9.9). |
| **Label** | One label: its goal card or next milestone, with its streak, and for a week, month or year its time, its map, and its focus (FR-9.10). |
| **Sign in** | Shown until the user signs in. App name and a **Sign in with Google** button. |
| **Checklist** | Named todo lists with done counts; one list's items to add, tick, open and delete, complete once all are ticked (FR-12.7); one item's text and description (FR-12). Renaming and deleting a list, and deleting an item, are in a ⋯ menu. |
| **Settings** | Opened from the gear on the Today screen. Timer durations (− and + buttons, saved as they change), the end-of-phase sound (a switch), the accent color (FR-15.1), on Android what the phone tracks (FR-14.2), account (email, sign out, delete account), **Clear data** (FR-10.9), sync status and **Sync now**. |

### 6.9 Project structure

```
src/
  app/              routing, layout, providers, platform detection
  features/
    today/          timeline, task row, day task editor
    unknown/        Unknown time screen, sleep suggestion (FR-13)
    timer/          timer screen, timer bar
    goals/
    statistics/
    settings/
  domain/           pure functions: time maths, timer engine, reconciliation, goal stats, validation
  platform/
    alerts/         TimerAlerts interface, web and native implementations
    phoneUse.ts     when the phone was locked and apps were on screen (Android plugin, FR-13.5, FR-14)
    phoneTracking.ts  what the phone tracks (device only)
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
  created_at  INTEGER NOT NULL,
  cleared_rev INTEGER NOT NULL DEFAULT 0  -- rev when all data was last cleared, 0 if never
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
| `POST /sync/push` | `{ changes: [{ kind, id, updatedAt, deleted, data }], clearedRev }`, at most 200 changes | `{ results: [{ kind, id, applied, current? }], rev }`. `current` is the stored copy when a change was rejected. `409`, with nothing stored, if `clearedRev` is out of date |
| `GET /sync/pull` | `?since=<rev>&limit=<n>` (n at most 500) | `{ changes: [...], rev, hasMore, clearedRev }`, ordered by rev |
| `POST /sync/clear` | | Deletes every record except the timer settings, and sets the user's `cleared_rev` |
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

A device that doesn't know `clearedRev` yet (its first sync) pulls before it pushes.

**Clearing all data (FR-10.9).** Deleting record by record would push a change for each one, and leave a tombstone for each on the server and every device. Instead, an account has one marker: `cleared_rev`, the rev at its last clear. `POST /sync/clear` bumps `rev`, sets `cleared_rev` to it, and deletes the records outright, in one batch.
- **Pull** returns `clearedRev`. If it isn't the one the device has, the device empties its record tables, pending changes, tombstones and timer in one transaction, saves the new marker, and pulls again from 0. The timer settings stay, with any pending change to them.
- **Push** sends the marker the device has. Every write in the batch checks it, so a device that was offline can't bring cleared data back: it gets a `409` and goes on to pull. An app from before clearing existed sends no marker, which counts as 0, so after a clear it can't push until it is updated.
- A device that has never pulled saves the marker without emptying anything: what it holds was added since signing in.
- The device that clears does nothing special. It syncs right after the request and drops its copy like the others.

Remote changes are applied with the same Dexie transaction rules as local writes, but without creating pending changes.

**Recording changes.** Every repository write sets `updatedAt = Date.now()` and writes a `pendingChanges` row in the same Dexie transaction. Every delete removes the row, writes a tombstone, and writes a pending change with `deleted: true`. Cascading deletes (a day task's focus sessions) record a tombstone for each removed record.

**What is not synced:** the active timer, the sync state, pending changes, and tombstones. Two devices can run timers at the same time. Each device's finished focus sessions sync normally.

**Known limits:**
- Validation rules (section 7), such as no overlapping tasks, are checked on the device that makes the change. Two offline devices can create tasks that overlap after sync. The app shows them as they are.
- Last write wins uses device clocks. A device with a clock several minutes off can lose or win a conflict it should not. This is acceptable for one person's own devices.
- Tombstones are kept on the server until all data is cleared. They are small.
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

### 6.13 Sleep and apps from phone use (Android)

The app's own Capacitor plugin, `PhoneUsePlugin.java`, registered in `MainActivity`, reads Android's usage events with `UsageStatsManager.queryEvents`, keeping four kinds: `KEYGUARD_HIDDEN` (unlock), `KEYGUARD_SHOWN` (lock), `SCREEN_INTERACTIVE` (on) and `SCREEN_NON_INTERACTIVE` (off). These exist from Android 9; the plugin returns none before that. The manifest declares `PACKAGE_USAGE_STATS`, which the user grants as Usage access in Settings (`Settings.ACTION_USAGE_ACCESS_SETTINGS`); `AppOpsManager` tells whether it is on.

```ts
interface PhoneUse {                                     // src/platform/phoneUse.ts; null except on Android
  isAllowed(): Promise<boolean>;
  openSettings(): Promise<void>;
  screenEvents(from: number, to: number): Promise<{ at: number; kind: 'unlock' | 'lock' | 'on' | 'off' }[]>;
  listApps(): Promise<{ id: string; name: string; recentMin: number }[]>;            // FR-14.2
  appEvents(from: number, to: number, apps: string[] | null): Promise<{             // FR-14.1; null: all apps
    events: { at: number; app: string; kind: 'start' | 'stop'; activity: string }[];
    names: Record<string, string>;
    earliest: number | null;
  }>;
}
```

For the night that ends on a date, the Unknown time screen reads the events from 12:00 the day before to 14:00 (or now), and `domain/sleep.ts` works out the sleep (FR-13.5): spans in use, then the stretches between them, then the longest that qualifies, then the times without the parts tasks cover. Android keeps a few days of usage events, so the suggestion is there when the user fills in the day that evening or the next; older days may have none.

For apps (FR-14), the plugin also lists launchable apps (`queryIntentActivities` for `MAIN`/`LAUNCHER`, minus `HOME`; the manifest declares both in `<queries>` so Android 11+ shows them) with their foreground minutes from `queryAndAggregateUsageStats`, and returns `ACTIVITY_RESUMED` / `ACTIVITY_PAUSED` events with each app's name and the time of the earliest event, which tells how far back Android's records go. `domain/appUse.ts` turns events into sessions, per-day minutes and stretches.

The alarm clock was considered as the source and rejected: `AlarmManager.getNextAlarmClock()` gives only the next alarm, with no history of when it rang, and says nothing about when the user fell asleep.

## 7. Validation rules

| Rule | Where |
|---|---|
| `0 <= startMin < endMin <= 1440` (a day task ending after midnight is split first, FR-4.4) | Day task form |
| No overlapping tasks within one day | Day task form |
| Timer settings: focus 1 to 120 min, breaks 1 to 60 min, long-break interval 1 to 10 | Settings |
| `startDate <= endDate` | Goal form |
| Hours on every item of a goal's checklist: 1 minute to 1000 hours | Goal page, item page |
| Goal name 1 to 60 characters, and at least one label | Goal form |
| Task name up to 60 characters | Day task form |
| Label name not empty and unique | Label picker |
| Timer can only start on a day task dated today, before its slot ends; a focus stops at the slot's end | Timer |
| Timer only for tasks with Track time on (FR-2.7) | Timer |
| Time added by hand: 1 to 1440 min, on a tracked task dated today or earlier | Time log |
| Todo list name 1 to 60 characters, item 1 to 300 characters, description up to 15,000 characters and the whole item up to 60,000 bytes as JSON | Todo screens |

## 8. Testing

- **Unit (`domain/`):** unknown time and the whole-day timeline; the day's split (a tracked task never timed, everyday time that needs no tick, an old untracked one not ticked, today up to now, several days, nothing known); sleep from screen events (lock screen or none, a look at the phone in the night, several looks, a longer use, no stretch long enough, tasks covering part of the night); app sessions (moves between an app's screens, another app in front, on screen at either end of the range), minutes per app and day, app stretches (joined, rounded, too short, overlapping) and splitting unknown time around them; timer remaining-time maths, pause/resume, reconciliation when the app was closed during focus, during break, and across both; long-break counting; periods and their names; the days compared with the period before (still going, over, months of different lengths, not recorded in full); focus by hour; goal stats edge cases (goal not started, ended, last day, over-completion, nothing scheduled in range, days with no plan in the middle of the range, scheduled time added or removed after the goal was created).
- **Sync (`src/sync`):** pending changes recorded in the same transaction as writes; push removes only unchanged pending changes; pull applies newer remote changes, ignores older ones, respects local tombstones and newer pending changes; two simulated devices converge after editing the same records offline.
- **Server (`server/`, in the Workers runtime with a local D1):** ID token checks (bad signature, wrong `aud`, wrong `iss`, expired) using a test key set; session expiry and logout; push last-write-wins and future-timestamp clamping; pull paging by rev; one user cannot read or write another user's records; account deletion removes everything; CORS allows only configured origins.
- **Component:** timer controls, task switch confirmation, day task form overlap errors.
- **End-to-end (Playwright, web):** add tasks to a few days, run a short focus session with a 1-minute setting, check the Statistics screen. Repeat with the network off. Run two browser profiles against a local Worker and check that changes made in one appear in the other.
- **Manual on real devices (required before release):**
  - Android: start a 25-minute timer, lock the screen, and confirm the alert rings on time. Repeat with the device forced into Doze (`adb shell dumpsys deviceidle force-idle`), with the app swiped away, and on at least one Xiaomi or Samsung phone.
  - iOS: same, with the app swiped away, in a Focus mode, and in silent mode.
  - Android sleep: turn on Usage access from the Unknown time screen, and check the next morning that the suggested sleep matches the night, including a night with the phone checked once.

## 9. Future

- Server push for web reminders (Cloudflare Worker + Durable Object alarm), if browser alerts prove insufficient.
- iOS AlarmKit (iOS 26+) so alerts ring through silent mode.
- Pruning old tombstones on the server.
- Real-time sync (for example, WebSockets through a Durable Object per user).
- Guesses for unknown time from what the user usually does at that time, on the Unknown time screen (FR-13.7).
- An optional evening reminder about the day's unknown time.

## 10. Decisions

| Question | Decision |
|---|---|
| iOS silent mode | Vibrate-only is accepted for v1. AlarmKit is deferred (FR-6.2, section 9). |
| Break auto-start | The break starts automatically when focus ends. The next focus waits for the user to tap start (FR-5.7). |
| Expected pace | Based on scheduled hours for the goal, with a calendar-day fallback when nothing is scheduled (FR-9, FR-9.4). |
| Timer across midnight | Credited in full to the day the session started (FR-5.12). |
| Backup and moving data between devices | Cloud sync replaces the planned JSON export/import (FR-11). |
| Goal target | Worked out from the checklist when shown, not stored, so devices that add items offline always agree on it (FR-8.2). |
| What counts towards a goal | Each task names its goal. Counting by label meant two goals couldn't share one, and all the time on it counted whether or not it was for the goal (FR-8.3). Suggested names fill the goal in, so it isn't picked every time (FR-4.5). |
| Goal checklists | An item points straight at its goal, with no list record between them, so two offline devices can't create two lists for one goal, and older app versions don't show checklists in the Todo tab (FR-8.4). |
| Description format | Stored as HTML. It is only ever shown by loading it into the editor, which drops anything outside its own formatting (scripts, styles, event handlers), so a stored description can't run code (FR-12.6). |
| Filled-in time | Saved as tasks, not a new kind of record: it reuses the timeline, sync and midnight splitting (FR-13.4). |
| Everyday time | Set by the label, not by a switch on each task, which had to be remembered every time and left odd mixes of tracked and untracked time under one label (FR-2.6). Track time only chooses between the timer and the slider: what was done counts the same either way (FR-2.7). Their tasks are still stored as untracked and done, so app versions from before this count them the same. |
| Marking done by hand | Stored as focus added by hand rather than a tick of its own, so goals, streaks and statistics have one figure to go by (FR-2.8). |
| Sleep source | When the phone was locked and unlocked (Usage access), not the alarm clock, which gives only the next alarm (6.13). Always a suggestion the user adds or changes (FR-13.5). |
| Phone tracking | Off until the user turns it on, per device (FR-14.2). App time only explains unknown time, shown without judgment (FR-14). |
| Day split | Every minute counted once, so the parts add up to the day: tasks by label, and unknown. Apps aren't parts: a total per app says little, so app stretches only explain unknown time, on the Unknown time screen (FR-14.3). A thin bar on Today with a list under it, rather than a pie, which can't show 7 or more parts on a phone. Only on Today: Stats showed the same numbers a second time. |
| Statistics | One period for the whole screen, so its figures compare, and all time rather than only focus, since the aim is to account for the day. Days are drawn by time of day, which shows habits (bedtimes, when work happens) that totals and stacked bars can't. |
| Streaks, milestones and best weeks | Worked out from the tasks and sessions when shown, not stored or synced, so filling in or fixing a past day corrects them (FR-9.12 to FR-9.14). |
| Computer time | Not tracked. A browser extension recorded time on sites, but site history is sensitive, couldn't sync without sending it to the server, and most computer time is in tasks already. Past time is added as a task. |
| Backend | Cloudflare Workers with D1 (SQLite), one database with a `user_id` on every row (6.11). |
| Sign-in | Google only. The app cannot be used without an account (FR-10.1). |
| Conflicts | Last write wins per record, by device clock, with future timestamps clamped (6.11). |
| Data saved before accounts existed | Not migrated. The app was not released, so the old local database is left unused (6.3). |

No open questions remain.
