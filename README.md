# Home Strength & Joint-Recovery Tracker

A mobile-first static web app for a 12-week home strength plan (15 lb / 20 lb dumbbells, bodyweight, light bands). It's built for a ~1-minute log after each session, with joint comfort and 24-hour recovery tracking.

- **No build step, no dependencies.** Plain HTML/CSS/JS, so it runs as-is on GitHub Pages.
- **Your data stays on your device** (browser `localStorage`). Nothing is uploaded. Export JSON/CSV regularly.
- **Works offline** after the first load, and can be added to your phone's home screen.

> This is a training log, not medical advice. If anything in the red-flag list appears, stop and see a doctor or PT.

## What's in it

| Tab | What it does |
| --- | --- |
| **Log** | Date, program week (1–12), session type (A / B / Minimum-Dose / Walk), habit anchor. Exercise cards are pre-filled from the plan for the selected phase: sets, reps, load chips (`BW` / `15 lb` / `20 lb` / Other), RIR chips (`1` `2` `3` `3+`). Includes **Copy previous session**, an expandable **Form & Cues** panel on every exercise, the 5-minute warm-up, and joint check-in (0 / 1–5 / 6+ plus a *Sharp pinch / swelling* flag) for Left Shoulder, Left Knee, Front Hip, and Lower Back. |
| **History** | Weekly strength counter (2–3 target, minimum-dose weeks called out), 6-week trend, next-day check-in prompts, and session cards with a **24-hour follow-up** (*Settled* / *Slightly stiff — hold load* / *Worse — deload next time*). A "worse" or "stiff" follow-up shows a deload/hold banner on your next log. |
| **Guide** | Silbernagel 24-hour rule, medical red flags, phase rules, Minimum-Dose Fallback, warm-up, and every Workout A/B exercise with cues. |
| **Data** | Export JSON, Export CSV, Import JSON, plan start date, and the **.ics reminder** generator. |

A red-flag banner is pinned at the top of every screen.

**Defaults by phase.** Weeks 1–4 cap sets at 3, default to 3 RIR, and start lunges/split squats at BW. Weeks 5+ use the plan's full set counts and 1–2 RIR targets (the chip defaults to the safer end; tap `1` if you went closer). Reps pre-fill at the *low* end of the plan range, so adjust to what you actually did. Minimum-Dose uses Exercises 1–4 of the workout you pick, at 2 sets.

## Deploy to GitHub Pages

1. Create a GitHub repo (e.g. `workout-tracker`) and push these files to the `main` branch root.
2. Repo **Settings → Pages → Build and deployment → Source: Deploy from a branch**, branch `main`, folder `/ (root)`.
3. After a minute your app is live at `https://<your-username>.github.io/<repo-name>/`.
4. On your phone, open the URL and use **Share → Add to Home Screen** (iOS) or **Install app** (Android/Chrome).

To try it locally: `python3 -m http.server 8000` in this folder, then open <http://localhost:8000>. (Opening `index.html` directly also works; only offline caching and the `data/logs.json` auto-import need `http(s)`.)

## Using it on a phone (recommended)

1. **Install it first.** iPhone: Safari → Share → **Add to Home Screen**. Android: Chrome → ⋮ → **Install app**. Then do all your logging from that icon.
   - **iPhone gotcha 1:** Safari may erase a regular website's saved data after ~7 days without a visit; Home Screen apps are exempt.
   - **iPhone gotcha 2:** the Home Screen app has its **own storage**, separate from Safari. If you already logged in Safari, tap *Export JSON* there, then *Import JSON* in the installed app.
2. **Back up occasionally.** *Data → Export JSON* opens your phone's share sheet (Save to Files, Drive, AirDrop, email). The History tab nags you if your last backup is over 2 weeks old.
3. The tab bar hides while the keyboard is open. Tap outside the field to bring it back.
4. Add the reminder from *Data → Calendar reminders* too. A calendar alert is the most reliable phone notification.

## Your data

- Stored in this browser only. Clearing site data or switching browsers/devices starts you fresh, so use **Data → Export JSON** now and then. Import merges by session id.
- `data/logs.json` ships empty. On a browser's *first* run the app imports whatever sessions are in it, which is a handy way to seed a new device.
- CSV has one row per exercise per session, with joint scores and the 24-hour follow-up. Cells starting with `= + - @` are prefixed with `'` so spreadsheets don't run them as formulas.

## Morning-of-workout reminders

GitHub Pages is static and can't push alerts itself. Pick either or both.

### Option A — GitHub Actions + ntfy (or Discord/Slack)

Workflow: [`.github/workflows/morning-reminder.yml`](.github/workflows/morning-reminder.yml). It sends *"Today: Workout B (Week 3: …) · Open the tracker: <your URL> · Keep it smooth, stop 1-3 RIR, and check next-day joint response."*

**Set up ntfy (free push):**
1. Install the **ntfy** app (iOS/Android) and subscribe to a topic with a **long random name**, e.g. `strength-7f3k9q2xv8m1`. Topic names on ntfy.sh are effectively public, and anyone who knows the name can read and post to it, so don't use something guessable.
2. In your repo: **Settings → Secrets and variables → Actions → New repository secret**, name `NTFY_TOPIC`, value is the topic name only (not the URL).
3. *(Optional)* Add a secret `WEBHOOK_URL` for a Discord or Slack incoming webhook. The payload carries both `content` (Discord) and `text` (Slack).
4. *(Optional)* **Variables** tab: `PLAN_START` = the date of Week 1 day 1 (`YYYY-MM-DD`), which adds "Week N: phase" to the message; `APP_URL` if your Pages URL isn't the default (e.g. a custom domain or a `<user>.github.io` repo).
5. **Actions → Morning workout reminder → Run workflow** to test. Manual runs always send.

**Which workout is "next"?**
1. If `data/logs.json` has sessions, it picks the opposite of the newest A/B entry (a Minimum-Dose session counts as its base workout). Commit a fresh **Export JSON** as `data/logs.json` to keep this current.
2. Otherwise, with `PLAN_START` set, it alternates A/B across Mon/Wed/Fri slots since that date.
3. Otherwise it says Workout A.

If you don't commit logs, rely on #2 (or just check the app's *Next up* line). It reads your real log history, so it stays correct after missed days.

**Timing, daylight saving, and caveats**
- GitHub cron is **UTC only**. The default is Mon/Wed/Fri at **7:00 AM Central**: `12:00 UTC` during CDT, `13:00 UTC` during CST. Both are scheduled, and a gate step sends only the one that matches the current Chicago offset, so you get one message year-round.
- To change days or time zone, edit **both** cron lines and the two `want=` strings in the gate step (and the `(0, 2, 4)` weekday tuple in the Python step, which uses Mon=0). For a different time zone, change `America/Chicago` and the UTC hours/offsets accordingly.
- Scheduled runs can start 5–60+ minutes late during busy periods. For exact-to-the-minute alerts use Option B.
- GitHub **disables scheduled workflows after 60 days without repo activity** (public repos). Committing an updated `data/logs.json` counts as activity and avoids this. If reminders stop, re-enable the workflow under the Actions tab.

### Option B — Calendar reminders (`.ics`)

Exact local time, immune to GitHub delays and clock changes.

1. Open the app → **Data → Calendar reminders**.
2. Choose days (default Mon/Wed/Fri) and time (default 7:00 AM), confirm the tracker URL, and tap **Download .ics reminders**.
3. Open the downloaded file on your phone or computer. It adds 12 weeks of recurring events (with an alert at event time and your URL in the notes) to Apple Calendar / Google Calendar.

Events use *floating* local time, so they stay at 7:00 on your device's clock through DST changes. The event can't know whether it's A or B, so tap through to the app's **Next up** line.

## Files

```text
index.html                      Tracker UI shell
styles.css                      Mobile-first styling (light/dark)
program.js                      12-week program, A/B templates, form cues
app.js                          State, logging, history, export/import, .ics
sw.js, manifest.webmanifest     Offline + "Add to Home Screen"
icon.svg
data/logs.json                  Optional seed / reminder data (ships empty)
.github/workflows/morning-reminder.yml
```

## Editing the program

All exercise data (sets, rep ranges, default loads, cue text) lives in [`program.js`](program.js). Change a value there and the Log and Guide tabs update. Saved sessions keep their own copy of exercise names and numbers, so edits don't rewrite history.

## Code tour: how it fits together

Every code file is commented line-by-line for reading and tinkering. Start with the header comment at the top of each file.

### The big picture

```text
index.html   empty page shell: header, 4 empty panels, tab bar
   │ loads, in this order
   ▼
program.js   defines PROGRAM (the plan: phases, warm-up, exercises, cues)
   ▼
app.js       reads PROGRAM + your saved data, draws each tab into the panels,
             and reacts to taps/typing
styles.css   how everything looks (colours are variables at the top)
sw.js        offline cache (runs in the background, separate from the page)
```

The loop inside `app.js` is always: **tap or type → change `state` → save to `localStorage` → redraw**.

### Where do I change…?

| I want to… | Edit |
| --- | --- |
| Change an exercise's sets, reps, default load, or cue text | [`program.js`](program.js) (field guide in the comment above `workouts`) |
| Add or remove an exercise | the `exercises` list in `program.js`. Keep each `id` unique and stable. Minimum-Dose uses the first 4 |
| Change phase rules or red-flag text | `phases` / `redFlags` in `program.js` |
| Change colours or the accent colour | the variables at the top of [`styles.css`](styles.css) (`--accent`, plus the dark-mode block) |
| Change button sizes / spacing | `--tap` and the `.chip`, `.btn`, `.card` rules in `styles.css` |
| Change the load buttons (BW / 15 lb / 20 lb) | `PRESETS` near the top of [`app.js`](app.js) |
| Change the RIR buttons or habit-anchor suggestions | `RIRS`, `ANCHORS` in `app.js` |
| Change what the defaults are for each phase (sets cap, starting RIR) | `buildExercises()` in `app.js` |
| Change the joint list or scoring thresholds | `JOINTS` and `jointAlert()` in `app.js` |
| Change the weekly target (3 sessions) or the status messages | `renderHistory()` and `stripHTML()` in `app.js` |
| Change the backup-reminder timing (14 days) | `stale` in `renderHistory()` |
| Add a new field to a saved session | `cleanLog()` (so it survives saving/import), then the form in `renderLog()`, then `onField()`/the click handler |
| Add a new tab | a `<section>` and a nav `<button>` in `index.html`, a render function and an entry in the `RENDER` table in `app.js` |
| Change the reminder message, days or time | [`morning-reminder.yml`](.github/workflows/morning-reminder.yml) (see the DST note above) |
| Force phones to pick up an update | bump `CACHE` (e.g. `'wt-v3'`) in [`sw.js`](sw.js) |

### Handy things to know

- **Try it locally:** `python3 -m http.server 8000`, then open <http://localhost:8000>. Reload after each edit. If you see stale content, hard-refresh or bump `CACHE` in `sw.js`.
- **If the app goes blank,** open the browser's developer console (desktop: right-click → Inspect → Console). A typo such as a missing comma shows up there with a file and line number. `git diff` shows exactly what you changed, and `git checkout -- <file>` undoes it.
- **HTML is built from template strings** in `app.js`, e.g. `` `<div>${esc(name)}</div>` ``. Always wrap user-typed text in `esc(...)` so it can't inject code.
- **Buttons are wired by attributes.** A button like `<button data-act="save">` is handled by the `case 'save':` in the single click listener near the bottom of `app.js`. To add a button, give it a `data-act` and add a matching `case`.
- **Data is stored in `localStorage`** under `wt.logs.v1` (sessions), `wt.draft.v1` (the form in progress), and `wt.settings.v1`. You can inspect them in the developer console under *Application → Local Storage*. To start completely fresh, delete those three keys.
- **Don't edit-and-test with your real data.** Export JSON first (Data tab), or open the app from `localhost` in a different browser, since `localStorage` is separate per address.

### Files that can't hold comments

JSON has no comment syntax, so these are explained here instead:

- `manifest.webmanifest`: tells Android/Chrome how to install the app: its `name`, `short_name` (label under the icon), `start_url`, `display: standalone` (full-screen, no browser bar), colours, and the icon list.
- `data/logs.json`: `{"version":1,"logs":[]}`, an optional seed file. On a browser's first visit, any sessions in `logs` are imported. The morning reminder also reads it to alternate A/B. Use *Data → Export JSON* to produce a file in this format.
- `icon.svg`, `icon-*.png`: the app icons (the PNGs are what phones actually use for the Home Screen).
