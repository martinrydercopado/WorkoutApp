// =============================================================================
// Home Strength Tracker — app.js
// =============================================================================
// This file is the whole "brain" of the app. All data lives in this browser's
// localStorage; nothing is ever sent anywhere.
//
// HOW TO READ THIS FILE
// ---------------------
// The app follows one simple loop:
//
//     user taps something  ->  we change `state`  ->  we re-draw the screen
//
//   1. `state` (below) is one plain object holding everything: saved sessions,
//      the form currently being filled in (the "draft"), and settings.
//   2. "render" functions (renderLog, renderHistory, ...) turn `state` into HTML
//      text and put it on the page with `.innerHTML = ...`.
//   3. A few "event listeners" near the bottom notice taps/typing and call the
//      right action function (saveDraft, copyPrevious, ...), which updates
//      `state` and calls a render function again.
//
// SECTIONS (search for the ---------- banners):
//   constants & state -> tiny helpers -> saving/loading -> cleaning data ->
//   program helpers -> Log tab -> History tab -> Guide tab -> Data tab ->
//   export/import -> calendar (.ics) -> tabs -> event listeners -> init
//
// Program content (exercises, cues, phases) lives in program.js, which is loaded
// first and provides the global `PROGRAM` object used below.
// =============================================================================

// Wrapping everything in `(() => { ... })();` keeps our variables private, so
// they can't clash with anything else on the page. It runs immediately.
(() => {
  // Strict mode turns some silent mistakes (like typos in variable names) into
  // visible errors, which makes debugging much easier.
  'use strict';

  // Short nickname for the program data from program.js.
  const P = PROGRAM;

  // The three keys we use in localStorage (the browser's small key/value store).
  // The "v1" lets us change the data format in the future without confusion.
  const LS = { logs: 'wt.logs.v1', draft: 'wt.draft.v1', settings: 'wt.settings.v1' };

  // The quick-tap load buttons. "Other" (custom text) is handled separately.
  // To add a button, e.g. '25 lb', add it here.
  const PRESETS = ['BW', '15 lb', '20 lb'];

  // The RIR (reps in reserve) buttons.
  const RIRS = ['1', '2', '3', '3+'];

  // Habit-anchor suggestion buttons. Edit this list to match your routine.
  const ANCHORS = ['Post-Coffee', 'After Bedtime', 'Lunch Break'];

  // Session types that count as "strength" (everything except WALK).
  // A = Workout A, B = Workout B, MIN = Minimum-Dose Fallback.
  const STRENGTH = ['A', 'B', 'MIN'];

  // The four joints we track. `id` is used in saved data and in HTML ids,
  // `label` is the full name on screen, `short` is used on compact history
  // cards, `hint` is the small helper text under the label.
  const JOINTS = [
    { id: 'shoulder', label: 'Left Shoulder / Scapula', short: 'L shoulder', hint: 'Catching, pinching, winging, or upper-trap shrugging' },
    { id: 'knee', label: 'Left Knee', short: 'L knee', hint: 'Ache, warmth, or swelling' },
    { id: 'hip', label: 'Front Hip / Hip Flexors', short: 'Front hip', hint: 'Pinching or tightness' },
    { id: 'back', label: 'Lower Back', short: 'Low back', hint: 'Ache or stiffness' },
  ];

  // The three possible answers to the next-day (24-hour) check-in.
  // The left side is the value we store; the right side is the button text.
  const FOLLOWUPS = {
    settled: 'Settled / Good',
    stiff: 'Slightly Stiff — Hold Load',
    worse: 'Worse / Swelling — Deload Next Time',
  };

  // A "regular expression" that matches dates written like 2026-12-02.
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  // THE STATE: the single source of truth for the whole app.
  //   logs     - every saved session (an array of objects)
  //   draft    - the session currently being filled in on the Log tab
  //   settings - small preferences (plan start date, reminder times, ...)
  //   tab      - which tab is showing: 'log' | 'history' | 'guide' | 'data'
  //   histLimit- how many history cards to show before "Show more"
  //   editing  - true when the draft is an existing session being edited
  const state = { logs: [], draft: null, settings: {}, tab: 'log', histLimit: 20, editing: false };

  /* ---------- tiny helpers ---------- */

  // `$('#id')` is a shortcut for "find the first element matching this CSS selector".
  const $ = (s, el = document) => el.querySelector(s);

  // `esc` makes text safe to place inside HTML. It swaps the five characters that
  // have special meaning in HTML (& < > " ') for harmless codes. We use it on
  // EVERY piece of user-typed or imported text we put into a template, so that
  // text like "<script>" shows up as plain text instead of running as code.
  // `s ?? ''` means "use an empty string if s is null or undefined".
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // Pads a number to two digits: 7 -> "07".
  const pad = n => String(n).padStart(2, '0');

  // Makes a unique id for each saved session. Uses the browser's built-in
  // generator when available, otherwise builds one from the clock + randomness.
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

  // --- Dates ---
  // We store dates as plain text like "2026-12-02" (not Date objects) so they
  // save to JSON cleanly and never shift because of time zones.

  // Date object -> "YYYY-MM-DD" text (using the phone's local time zone).
  const toStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  // "YYYY-MM-DD" text -> Date object at local midnight. (Months are 0-based in
  // JavaScript, hence `m - 1`.)
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

  // Today's date as text.
  const today = () => toStr(new Date());

  // Date text plus/minus a number of days, returned as date text.
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return toStr(d); };

  // Whole days from date `a` to date `b` (864e5 = milliseconds in a day).
  // Math.round protects against daylight-saving days being 23 or 25 hours long.
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);

  // The Monday of the week containing date `s`. JavaScript's getDay() gives
  // Sunday=0 ... Saturday=6; `(getDay() + 6) % 7` converts that to Monday=0.
  // We use this to group sessions into weeks that start on Monday.
  const mondayOf = s => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return toStr(d); };

  // Friendly display like "Wed, Dec 2" (the format follows the phone's language).
  const fmt = s => parse(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  // True only for a real calendar date in "YYYY-MM-DD" form. The last check
  // catches impossible dates like 2026-02-30 (which would roll over to March).
  const validDate = s => typeof s === 'string' && DATE_RE.test(s) && toStr(parse(s)) === s;

  // --- Saving & loading (localStorage) ---

  // We only want to warn about broken storage once, not on every keystroke.
  let storageWarned = false;

  // Load a value saved under `key`. If nothing is saved, or it's corrupted,
  // return `fallback` instead of crashing. (`try/catch` = "attempt this; if it
  // throws an error, do the catch part instead".)
  function read(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  }

  // Save `val` under `key` as JSON text. Saving can fail (private browsing, full
  // storage), so we catch that, warn the user once, and report success/failure.
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch {
      if (!storageWarned) { storageWarned = true; toast('Browser storage is unavailable — export your data often.'); }
      return false;
    }
  }

  // --- Toast: the small message that pops up near the bottom ---
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    // Adding the "show" class makes it visible (see #toast.show in styles.css).
    t.classList.add('show');
    // If a previous toast is still counting down, cancel that timer first.
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
  }

  /* ---------- sanitising (used for storage reads AND imports) ---------- */
  // Data can come from places we don't fully control: an imported file, or old
  // saved data from a previous version. Before trusting any of it we "clean" it:
  // force every field to the right type, length and range. This prevents
  // crashes and keeps junk (or malicious text) out of the app.

  // `str`: accept text or numbers, convert to text, cut to at most `n` characters.
  // Anything else (objects, null, ...) becomes an empty string.
  const str = (v, n = 200) => (typeof v === 'string' || typeof v === 'number') ? String(v).slice(0, n) : '';

  // `num`: convert to a whole number and force it between `min` and `max`.
  // If it isn't a number at all, use the fallback `fb`.
  const num = (v, min, max, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb; };

  // Takes ANY object `r` that is supposed to be a session and returns a clean,
  // complete session object, or `null` if it's unusable (bad date or type).
  // Used when: loading from storage, importing a file, and saving the draft.
  function cleanLog(r) {
    if (!r || typeof r !== 'object' || !validDate(r.date) || !P.types[r.type]) return null;

    // Joint scores: 0-6 (6 means "6+"), plus the sharp-pinch/swelling flag.
    // Missing joints default to score 0, no flag.
    const joints = {};
    JOINTS.forEach(j => {
      const v = (r.joints && r.joints[j.id]) || {};
      joints[j.id] = { score: num(v.score, 0, 6, 0), flag: v.flag === true };
    });

    // Exercises: keep at most 20, and clean each one's fields.
    const exercises = (Array.isArray(r.exercises) ? r.exercises : []).slice(0, 20).map(e => {
      e = e || {};
      const o = {
        key: str(e.key, 40), name: str(e.name, 120),
        sets: num(e.sets, 0, 99, 0), reps: str(e.reps, 6),
        // Only allow the known RIR values; anything else becomes "not set".
        load: str(e.load, 30), rir: RIRS.includes(String(e.rir)) ? String(e.rir) : '',
      };
      // Exercises with a second part (e.g. "+ side plank") carry sets2/reps2.
      if (e.sets2 != null || e.reps2 != null) { o.sets2 = num(e.sets2, 0, 99, 0); o.reps2 = str(e.reps2, 6); }
      return o;
    });

    // The final, trusted session object. This list is the "shape" of a saved
    // session — if you add a new field to the app, add it here too.
    return {
      id: str(r.id, 60) || uid(),
      createdAt: str(r.createdAt, 40) || new Date().toISOString(),
      date: r.date,
      week: num(r.week, 1, 12, 1),
      type: r.type,
      // `base` only matters for Minimum-Dose sessions (which workout they're based on).
      base: r.type === 'MIN' ? (r.base === 'B' ? 'B' : 'A') : null,
      anchor: str(r.anchor, 40),
      exercises,
      walkMin: str(r.walkMin, 4),
      joints,
      notes: str(r.notes, 1000),
      followUp: FOLLOWUPS[r.followUp] ? r.followUp : null,
    };
  }

  /* ---------- program helpers ---------- */

  // Which of the three phases a week number (1-12) belongs to.
  // `|| P.phases[0]` is a safety net that falls back to phase 1.
  const phaseOf = w => P.phases.find(p => w >= p.weeks[0] && w <= p.weeks[1]) || P.phases[0];

  // Builds the starting list of exercise rows for a session, pre-filled from the
  // plan (this is what makes logging fast). `type` is 'A' | 'B' | 'MIN' | 'WALK',
  // `base` says which workout a Minimum-Dose session copies, `week` picks the phase.
  function buildExercises(type, base, week) {
    // Walks have no exercises.
    if (!STRENGTH.includes(type)) return [];
    const ph = phaseOf(week);
    // Minimum-Dose uses the exercise list of its base workout, first four only.
    let list = P.workouts[type === 'MIN' ? base : type].exercises;
    if (type === 'MIN') list = list.slice(0, 4);
    return list.map(ex => {
      const o = {
        key: ex.id, name: ex.name,
        // Sets: Minimum-Dose = 2. Phase 1 caps at 3. Otherwise the plan's number.
        sets: type === 'MIN' ? 2 : (ph.id === 1 ? Math.min(ex.sets, 3) : ex.sets),
        // Reps start at the LOW end of the plan's range; you tap to adjust.
        reps: String(ex.reps[0]),
        // Default load for this phase (loads[0] = phase 1, [1] = phase 2, ...).
        load: ex.loads[ph.id - 1],
        // Phase 1 aims for 3 RIR; later phases use each exercise's own default.
        rir: ph.id === 1 ? '3' : ex.rir,
      };
      // Exercises with a second part (e.g. "+ side plank") also get sets2/reps2.
      if (ex.extra) { o.sets2 = ex.extra.sets; o.reps2 = String(ex.extra.reps[0]); }
      return o;
    });
  }

  // A fresh joint check-in: everything "0 = none", nothing flagged.
  // `Object.fromEntries` turns a list of [key, value] pairs into an object.
  const blankJoints = () => Object.fromEntries(JOINTS.map(j => [j.id, { score: 0, flag: false }]));

  // All saved sessions, newest first (by date, then by when they were created).
  // `[...state.logs]` makes a copy so sorting doesn't reorder the original.
  const sortedLogs = () => [...state.logs].sort((a, b) =>
    b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  // Which workout is next: the opposite of the most recent A/B session.
  // A Minimum-Dose session counts as the workout it was based on.
  function nextWorkout() {
    const last = sortedLogs().find(l => STRENGTH.includes(l.type));
    if (!last) return 'A';
    const kind = last.type === 'MIN' ? last.base : last.type;
    return kind === 'A' ? 'B' : 'A';
  }

  // The program week to pre-select when starting a new session.
  // If you set a plan start date, it's calculated from the calendar; otherwise
  // we reuse the week from your last saved session (or week 1).
  function initialWeek() {
    const sd = state.settings.startDate;
    if (validDate(sd)) return Math.min(12, Math.max(1, Math.floor(daysBetween(sd, today()) / 7) + 1));
    return num(state.settings.week, 1, 12, 1);
  }

  // Creates a brand-new empty "draft" session for the Log tab: today's date,
  // the next workout in the A/B rotation, exercises pre-filled from the plan.
  // `touched` becomes true once you edit anything, so we know not to overwrite
  // your changes when you switch weeks.
  function newDraft() {
    const type = nextWorkout();
    const week = initialWeek();
    return {
      id: null, createdAt: null, date: today(), week, type, base: 'A', anchor: '',
      exercises: buildExercises(type, 'A', week), walkMin: '',
      joints: blankJoints(), notes: '', touched: false,
    };
  }

  // Save helpers: write the matching part of `state` to localStorage.
  // Call these after changing the corresponding data.
  const persistLogs = () => write(LS.logs, state.logs);
  const persistDraft = () => write(LS.draft, state.draft);
  const persistSettings = () => write(LS.settings, state.settings);

  // Marks the draft as edited by the user and saves it.
  const touch = () => { state.draft.touched = true; persistDraft(); };

  // Counts strength sessions per week. Returns a Map (like an object) from
  // "Monday's date" to { count: total sessions, min: how many were Minimum-Dose }.
  function weekCounts() {
    const m = new Map();
    state.logs.forEach(l => {
      if (!STRENGTH.includes(l.type)) return;
      const k = mondayOf(l.date);
      const o = m.get(k) || { count: 0, min: 0 };
      o.count++; if (l.type === 'MIN') o.min++;
      m.set(k, o);
    });
    return m;
  }

  /* ---------- rendering: shared pieces ---------- */
  // From here on, many functions build HTML as text using "template literals":
  // text between backticks ` ` where ${...} inserts a value. The result is a
  // string like '<div>...</div>' that gets assigned to an element's innerHTML.

  // The "How to do it / Focus & guardrails" box for one exercise (or warm-up item).
  // `ex.how` is a list of steps: several -> bullet list, one -> a paragraph.
  function cuesHTML(ex) {
    const how = ex.how.length > 1
      ? `<ul>${ex.how.map(h => `<li>${esc(h)}</li>`).join('')}</ul>`
      : `<p>${esc(ex.how[0])}</p>`;
    return `<div class="body"><strong>How to do it</strong>${how}<div class="guard"><strong>Focus &amp; guardrails:</strong> ${esc(ex.focus)}</div></div>`;
  }

  // The collapsible 5-minute warm-up. `<details>` is a built-in HTML element that
  // opens/closes when tapped — no JavaScript needed. `open` = start expanded.
  function warmupHTML(open) {
    return `<details class="card cues" ${open ? 'open' : ''}><summary>5-Minute Dynamic Warm-Up</summary><ol>${
      P.warmup.map(w => `<li><strong>${esc(w.name)}</strong> <em>(${esc(w.dose)})</em>${cuesHTML(w)}</li>`).join('')
    }</ol></details>`;
  }

  // The collapsible "Phase N rules" box shown under the week picker.
  function phaseHTML(week) {
    const ph = phaseOf(week);
    return `<details class="cues"><summary>Phase ${ph.id}: ${esc(ph.name)} — rules</summary><div class="body"><ul>${
      ph.bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div></details>`;
  }

  // One tappable "chip" button, used everywhere (load, RIR, joints, ...).
  //   label   - text on the button
  //   attrs   - extra HTML attributes, e.g. 'data-act="load" data-val="15 lb"'
  //   pressed - true/false: is it the currently selected one?
  //   cls     - optional extra CSS class
  // `aria-pressed` does two jobs: it tells screen readers the selected state AND
  // our CSS uses it to colour the selected chip (see .chip[aria-pressed=true]).
  const chip = (label, attrs, pressed, cls = '') =>
    `<button type="button" class="chip ${cls}" ${attrs} aria-pressed="${pressed}">${esc(label)}</button>`;

  /* ---------- Log tab ---------- */

  // Decides what warning text (if any) to show under a joint's buttons.
  // Returns [cssClass, message]. Score 6+ or the sharp/swelling flag -> red stop
  // warning; 1-5 -> gentle reminder of the 24-hour rule; 0 -> nothing.
  function jointAlert(j) {
    const v = state.draft.joints[j];
    if (v.flag || v.score >= 6) {
      return ['danger', 'Painful or flagged — stop the movements that provoke it today. Swelling, warmth, sharp pinching, or catching → see the red-flag list and consider a doctor/PT.'];
    }
    if (v.score >= 1) return ['ok', 'Mild is fine if it stays ≤5/10, isn’t worsening, and settles within 24 h.'];
    return ['ok', ''];
  }

  // Updates just one joint's warning text in place (without redrawing the whole
  // form, which would reset scroll position and open panels).
  function updateJointAlert(j) {
    const el = $(`#jalert-${j}`);
    if (!el) return;
    const [cls, msg] = jointAlert(j);
    el.className = `jalert ${cls}`;
    el.textContent = msg;
  }

  // One "[ − ] 12 [ + ]" number control.
  //   i     - which exercise row this belongs to (its position in the draft)
  //   f     - which field it edits: 'sets', 'reps', 'sets2' or 'reps2'
  //   label - visible label ("Sets", "Reps / side", ...)
  //   val   - the current value
  // The `data-...` attributes are how the click/typing listeners later know which
  // exercise and field was touched (they read them back via `element.dataset`).
  function stepperHTML(i, f, label, val) {
    const id = `ex-${i}-${f}`;
    return `<div class="stepper"><span id="${id}-l">${esc(label)}</span><div class="ctl">
      <button type="button" data-act="step" data-i="${i}" data-f="${f}" data-d="-1" aria-label="Decrease ${esc(label)}">−</button>
      <input type="number" inputmode="numeric" min="0" max="999" data-i="${i}" data-f="${f}" value="${esc(val)}" aria-labelledby="${id}-l">
      <button type="button" data-act="step" data-i="${i}" data-f="${f}" data-d="1" aria-label="Increase ${esc(label)}">+</button>
    </div></div>`;
  }

  // One full exercise card: name, target, sets/reps steppers, optional second
  // part, load chips, custom-load box, RIR chips, and the Form & Cues panel.
  //   e - this exercise's entry in the draft (what you've entered so far)
  //   i - its position in the draft's exercise list
  function exerciseHTML(e, i) {
    // `def` is the plan's description of this exercise (from program.js), used
    // for the target text, labels and cues. It may be missing for imported data.
    const def = P.byId[e.key];
    // "custom" = the load isn't one of the quick-tap presets, so show the text box.
    const custom = !PRESETS.includes(e.load);
    return `<article class="ex" data-i="${i}">
      <h3>${esc(e.name)}</h3>
      ${def ? `<p class="target">${esc(def.dose)} · target ${esc(def.target)}</p>` : ''}
      <div class="steppers">
        ${stepperHTML(i, 'sets', 'Sets', e.sets)}
        ${stepperHTML(i, 'reps', def ? def.repLabel : 'Reps', e.reps)}
      </div>
      ${def && def.extra ? `<div class="extra"><div class="steppers">
        ${stepperHTML(i, 'sets2', `${def.extra.label.split(' (')[0]} sets`, e.sets2 ?? '')}
        ${stepperHTML(i, 'reps2', def.extra.label, e.reps2 ?? '')}
      </div></div>` : ''}
      <div class="lbl" id="ld-${i}">Load</div>
      <div class="chips" role="group" aria-labelledby="ld-${i}">
        ${PRESETS.map(p => chip(p, `data-act="load" data-i="${i}" data-val="${p}"`, e.load === p)).join('')}
        ${chip('Other', `data-act="load" data-i="${i}" data-val="other"`, custom)}
      </div>
      <input type="text" class="custom-load" data-i="${i}" data-f="load" maxlength="30" placeholder="e.g. 25 lb, band" aria-label="Custom load" value="${custom ? esc(e.load) : ''}" ${custom ? '' : 'hidden'}>
      <div class="lbl" id="rr-${i}">RIR (reps in reserve)</div>
      <div class="chips" role="group" aria-labelledby="rr-${i}">
        ${RIRS.map(r => chip(r, `data-act="rir" data-i="${i}" data-val="${r}"`, e.rir === r)).join('')}
      </div>
      ${def ? `<details class="cues"><summary>Form &amp; Cues</summary>${cuesHTML(def)}</details>` : ''}
    </article>`;
  }

  // The four joint check-in boxes. Each has chips 0-5 and "6+", the
  // "Sharp pinch / swelling" flag, and a warning line that updateJointAlert()
  // fills in as you tap.
  function jointsHTML() {
    return JOINTS.map(j => {
      const v = state.draft.joints[j.id];
      const [cls, msg] = jointAlert(j.id);
      return `<fieldset class="joint">
        <legend>${esc(j.label)}</legend>
        <p class="hint">${esc(j.hint)}</p>
        <div class="chips tight" role="group" aria-label="${esc(j.label)} comfort, 0 none, 1 to 5 mild, 6 plus painful">
          ${[0, 1, 2, 3, 4, 5, 6].map(n => chip(n === 6 ? '6+' : String(n), `data-act="joint" data-j="${j.id}" data-val="${n}"`, v.score === n)).join('')}
          ${chip('Sharp pinch / swelling', `data-act="flag" data-j="${j.id}"`, v.flag, 'flag')}
        </div>
        <p class="jalert ${cls}" id="jalert-${j.id}" aria-live="polite">${esc(msg)}</p>
      </fieldset>`;
    }).join('');
  }

  // The red/yellow banner at the top of the Log tab that carries over your last
  // 24-hour check-in: "worse" -> deload today; "stiff" -> hold the same load.
  // Returns '' (nothing) if the last session settled fine or has no follow-up yet.
  function carryOverHTML() {
    const last = sortedLogs().find(l => STRENGTH.includes(l.type));
    if (!last || !last.followUp || last.followUp === 'settled') return '';
    if (last.followUp === 'worse') {
      return `<div class="note danger"><strong>Deload today.</strong> Your last session (${esc(fmt(last.date))}) was marked “Worse / Swelling.” Drop a load step and cut 1–2 sets, keep RIR at 3+. If swelling or warmth persists, see a doctor/PT.</div>`;
    }
    return `<div class="note warn"><strong>Hold load.</strong> Your last session (${esc(fmt(last.date))}) left you slightly stiff — repeat the same loads, don’t progress yet.</div>`;
  }

  // The small strip at the very top of the Log tab: "This week: 1/3 · Next up: B".
  function stripHTML() {
    const wc = weekCounts().get(mondayOf(today())) || { count: 0 };
    return `<div class="note"><strong>This week:</strong> ${wc.count}/3 strength sessions · <strong>Next up:</strong> Workout ${nextWorkout()}</div>`;
  }

  // Draws the whole Log tab from `state.draft`. This is the biggest template in
  // the app. Because it replaces everything, we only call it when the layout
  // really changes (switching session type, copying a previous session, saving).
  // Small changes (tapping a chip, typing a number) are handled in place by the
  // event listeners further down, so your scroll position isn't disturbed.
  function renderLog() {
    const d = state.draft;
    // Walks show a minutes box; strength sessions show exercise cards.
    const strength = STRENGTH.includes(d.type);
    $('#view-log').innerHTML = `
      ${stripHTML()}
      ${carryOverHTML()}
      ${state.editing ? `<div class="note warn">Editing the session from ${esc(fmt(d.date))}. <button type="button" class="link" data-act="cancelEdit">Cancel edit</button></div>` : ''}
      <section class="card">
        <div class="grid2">
          <label>Date <input type="date" id="f-date" value="${esc(d.date)}"></label>
          <label>Program week <select id="f-week">${
            Array.from({ length: 12 }, (_, k) => k + 1).map(w => `<option value="${w}" ${w === d.week ? 'selected' : ''}>Week ${w}</option>`).join('')
          }</select></label>
        </div>
        <div id="phaseBox">${phaseHTML(d.week)}</div>
        <div class="lbl" id="lbl-type">Session type</div>
        <div class="chips big" role="group" aria-labelledby="lbl-type">
          ${Object.entries(P.types).map(([k, v]) => chip(v, `data-act="type" data-val="${k}"`, d.type === k)).join('')}
        </div>
        ${d.type === 'MIN' ? `<div class="lbl" id="lbl-base">Based on</div>
          <div class="chips" role="group" aria-labelledby="lbl-base">
            ${['A', 'B'].map(b => chip(`Workout ${b}`, `data-act="base" data-val="${b}"`, d.base === b)).join('')}
          </div>` : ''}
        <label style="margin-top:.7rem">Habit anchor
          <input type="text" id="f-anchor" maxlength="40" placeholder="e.g. Post-Coffee" value="${esc(d.anchor)}">
        </label>
        <div class="chips" style="margin-top:.4rem" role="group" aria-label="Habit anchor suggestions">
          ${ANCHORS.map(a => chip(a, `data-act="anchor" data-val="${esc(a)}"`, d.anchor === a)).join('')}
        </div>
      </section>

      ${strength ? warmupHTML(false) : ''}

      ${strength ? `
        <div class="sec-head"><h2>Exercises</h2>
          <button type="button" class="btn small" data-act="copyPrev">Copy previous session</button></div>
        ${d.exercises.map(exerciseHTML).join('')}
      ` : `
        <section class="card"><h2>Walk / Mobility</h2>
          <label>Minutes <input type="number" inputmode="numeric" min="0" max="999" id="f-walk" value="${esc(d.walkMin)}"></label>
          <p class="fine">Easy walking or mobility is recovery work — it doesn’t count toward the weekly strength total.</p>
          <div class="btnrow"><button type="button" class="btn small" data-act="copyPrev">Copy previous walk</button></div>
        </section>`}

      <section class="card">
        <h2>Joint comfort today</h2>
        <p class="fine">0 = none · 1–5 mild/manageable · 6+ painful/stop.</p>
        ${jointsHTML()}
      </section>

      <section class="card">
        <label>Notes <textarea id="f-notes" maxlength="1000" placeholder="Catching, warmth, how it felt…">${esc(d.notes)}</textarea></label>
        <div class="btnrow"><button type="button" class="btn primary block" data-act="save">${state.editing ? 'Save changes' : 'Save session'}</button></div>
      </section>`;
    updateBadge();
  }

  // Updates the "Week 3 · Build" badge in the top-right of the page header.
  function updateBadge() {
    const ph = phaseOf(state.draft.week);
    $('#weekBadge').textContent = `Week ${state.draft.week} · ${ph.short}`;
  }

  /* ---------- Log tab actions ---------- */
  // These functions change `state.draft` (or saved data) in response to taps.

  // Highlights one chip in a row and un-highlights its siblings, by flipping
  // `aria-pressed` (the CSS colours whichever chip has aria-pressed="true").
  // `btn.parentElement` is the row of chips that contains the tapped button.
  function setPressed(btn) {
    btn.parentElement.querySelectorAll('[aria-pressed]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  }

  // Switches the draft to a different session type / base workout and rebuilds
  // the exercise list from the plan defaults. If you've already edited the
  // numbers, we ask first, because this replaces them.
  function rebuild(type, base) {
    const d = state.draft;
    if (d.touched && STRENGTH.includes(d.type) && !confirm('Replace the exercises you’ve edited with the plan defaults?')) return;
    base = base || 'A';
    d.type = type; d.base = base;
    d.exercises = buildExercises(type, base, d.week);
    d.touched = false;
    persistDraft();
    renderLog();
  }

  // "Copy previous session": fills the draft's sets/reps/load/RIR from your most
  // recent session that included the same exercises, so you only tweak changes.
  function copyPrevious() {
    const d = state.draft;
    // Don't copy from the very session we're currently editing.
    const logs = sortedLogs().filter(l => l.id !== d.id);

    // Walks: just copy the last walk's minutes and habit anchor.
    if (!STRENGTH.includes(d.type)) {
      const prev = logs.find(l => l.type === 'WALK');
      if (!prev) return toast('No previous walk logged yet.');
      d.walkMin = prev.walkMin; d.anchor = prev.anchor;
      persistDraft(); renderLog(); return toast('Copied last walk.');
    }

    // Strength: prefer the latest session of the SAME type; otherwise fall back
    // to any strength session that shares at least one exercise (e.g. copying a
    // full Workout A into a Minimum-Dose session based on A).
    const keys = new Set(d.exercises.map(e => e.key));
    const sameType = logs.find(l => l.type === d.type && l.exercises.some(e => keys.has(e.key)));
    const prev = sameType || logs.find(l => STRENGTH.includes(l.type) && l.exercises.some(e => keys.has(e.key)));
    if (!prev) return toast('No previous session with these exercises yet.');

    // For each exercise in the draft, find the matching one in the old session
    // (matched by `key`) and copy its numbers across. `{ ...e, sets: ... }`
    // means "a copy of e with these fields replaced".
    d.exercises = d.exercises.map(e => {
      const p = prev.exercises.find(x => x.key === e.key);
      return p ? { ...e, sets: p.sets, reps: p.reps, load: p.load, rir: p.rir || e.rir,
        ...(p.sets2 != null ? { sets2: p.sets2, reps2: p.reps2 } : {}) } : e;
    });
    if (prev.anchor && !d.anchor) d.anchor = prev.anchor;
    d.touched = true;
    persistDraft(); renderLog();
    toast(`Copied from ${fmt(prev.date)} — tweak what changed.`);
  }

  // "Save session": turns the draft into a saved session, stores it, resets the
  // form for next time, and jumps to the History tab.
  function saveDraft() {
    const d = state.draft;
    if (!validDate(d.date)) return toast('Pick a valid date first.');
    // `existing` is the saved session being edited (if any), so we overwrite it
    // instead of creating a duplicate, and keep its 24-hour follow-up answer.
    const existing = d.id && state.logs.find(l => l.id === d.id);
    const log = cleanLog({ ...d, id: d.id || uid(), createdAt: d.createdAt || new Date().toISOString(), followUp: existing ? existing.followUp : null });
    if (existing) state.logs[state.logs.indexOf(existing)] = log; else state.logs.push(log);
    persistLogs();
    // Remember this week number as the default for the next new session.
    state.settings.week = log.week; persistSettings();
    // Did any joint hit 6+ or get the sharp/swelling flag? (changes the toast text)
    const flagged = JOINTS.some(j => log.joints[j.id].flag || log.joints[j.id].score >= 6);
    state.editing = false;
    state.draft = newDraft();
    persistDraft();
    renderLog();
    switchTab('history');
    toast(flagged ? 'Saved. A joint was flagged — take it easy and check the red-flag list.' : 'Saved. Remember tomorrow’s 24-hour check-in.');
  }

  // "Edit" on a history card: loads that saved session back into the form.
  // `structuredClone` makes a deep copy so edits don't change the saved
  // session until you press "Save changes".
  function editLog(id) {
    const l = state.logs.find(x => x.id === id);
    if (!l) return;
    state.draft = { ...structuredClone(l), base: l.base || 'A', touched: true };
    state.editing = true;
    persistDraft(); renderLog(); switchTab('log');
  }

  /* ---------- History tab ---------- */

  // One saved-session card: title, exercise lines, joint pills, notes,
  // 24-hour follow-up buttons, and Edit/Delete buttons.
  function logCardHTML(l) {
    // Joint "pills": only joints with a non-zero score or a flag are listed.
    // Colour: red ('bad') for 6+/flagged, yellow ('mid') for 4-5, green otherwise.
    const pills = JOINTS.map(j => {
      const v = l.joints[j.id];
      if (!v.score && !v.flag) return '';
      const cls = v.flag || v.score >= 6 ? 'bad' : v.score >= 4 ? 'mid' : '';
      return `<span class="pill ${cls}">${esc(j.short)} ${v.score >= 6 ? '6+' : v.score}${v.flag ? ' · sharp/swelling' : ''}</span>`;
    }).join('') || '<span class="pill">Joints: all clear</span>';

    // One line per exercise, e.g. "RDL — 3×12 @ 15 lb · 2 RIR".
    const exs = l.exercises.map(e => {
      const def = P.byId[e.key];
      const extra = e.sets2 != null && def && def.extra ? ` + ${e.sets2}×${esc(e.reps2 || '?')}` : '';
      return `<li>${esc(def ? def.short : e.name)} — ${e.sets}×${esc(e.reps || '?')}${extra} @ ${esc(e.load || '—')}${e.rir ? ` · ${esc(e.rir)} RIR` : ''}</li>`;
    }).join('');

    const title = P.types[l.type] + (l.type === 'MIN' ? ` (${l.base})` : '');
    return `<article class="log">
      <header><h3>${esc(fmt(l.date))} — ${esc(title)}</h3><span class="meta">Wk ${l.week}${l.anchor ? ' · ' + esc(l.anchor) : ''}</span></header>
      ${l.type === 'WALK' ? `<p>${l.walkMin ? esc(l.walkMin) + ' min' : 'Duration not logged'}</p>` : `<ul class="exs">${exs}</ul>`}
      <div class="pills">${pills}</div>
      ${l.notes ? `<p class="fine">${esc(l.notes)}</p>` : ''}
      ${STRENGTH.includes(l.type) ? followUpHTML(l) : ''}
      <div class="btnrow">
        <button type="button" class="btn small" data-act="edit" data-id="${esc(l.id)}">Edit</button>
        <button type="button" class="btn small danger" data-act="del" data-id="${esc(l.id)}">Delete</button>
      </div>
    </article>`;
  }

  // The three 24-hour follow-up buttons for a session. `prefix` makes the HTML
  // ids unique when the same session appears twice on screen (once in the
  // "Next-day check-in" box and once in the history list).
  function followUpHTML(l, prefix = 'fu') {
    return `<div class="lbl" id="${prefix}-${esc(l.id)}">24-hour follow-up</div>
      <div class="fu" role="group" aria-labelledby="${prefix}-${esc(l.id)}">${
        Object.entries(FOLLOWUPS).map(([k, v]) => chip(v, `data-act="followup" data-id="${esc(l.id)}" data-val="${k}"`, l.followUp === k)).join('')
      }</div>`;
  }

  // Draws the History tab: the weekly dashboard, pending check-ins, backup
  // reminder, and the list of saved sessions.
  function renderHistory() {
    // --- This week's numbers ---
    const counts = weekCounts();
    const thisMon = mondayOf(today());
    const cur = counts.get(thisMon) || { count: 0, min: 0 };
    // Encouraging status line based on how many sessions you've done (target 2-3).
    const status = cur.count === 0 ? 'No sessions yet — aim for 2–3.'
      : cur.count === 1 ? 'One down — one more hits the 2-session minimum.'
      : cur.count === 2 ? 'Target met (2–3 per week). A third is optional.'
      : 'Full week — nicely done.';
    // If every session this week was Minimum-Dose, say so.
    const minNote = cur.count > 0 && cur.min === cur.count ? ' <strong>Minimum-dose week</strong> — that’s fine on a disrupted week.' : '';

    // The last 6 weeks (oldest to newest) for the little bar chart.
    // `Array.from({length: 6}, fn)` builds an array of 6 items by calling fn.
    const weeks = Array.from({ length: 6 }, (_, k) => addDays(thisMon, (k - 5) * 7));
    const vals = weeks.map(w => (counts.get(w) || { count: 0 }).count);

    // Sessions from the last 7 days (before today) that still need a 24-hour answer.
    const due = sortedLogs().filter(l => STRENGTH.includes(l.type) && !l.followUp && l.date < today() && l.date >= addDays(today(), -7));
    const logs = sortedLogs();

    // Backup reminder: show if you have 3+ sessions and haven't exported in 14 days.
    const le = state.settings.lastExport;
    const stale = logs.length >= 3 && (!validDate(le) || daysBetween(le, today()) > 14);
    const staleHTML = stale
      ? `<div class="note warn">Your data lives only on this phone. <strong>${validDate(le) ? 'Last backup: ' + esc(fmt(le)) : 'No backup yet'}</strong> — tap <button type="button" class="link" data-tab="data">Data → Export JSON</button> and save it to Files or Drive.</div>`
      : '';

    $('#view-history').innerHTML = `
      ${staleHTML}
      <section class="card">
        <h2>This week</h2>
        <div class="big-num">${cur.count}<span class="fine"> / 3 strength sessions</span></div>
        <div class="dots" aria-hidden="true">${[0, 1, 2].map(k => `<span class="dot ${k < cur.count ? 'on' : ''}"></span>`).join('')}</div>
        <p>${status}${minNote}</p>
        <p><strong>Next up:</strong> Workout ${nextWorkout()}</p>
        <div class="weeks" role="img" aria-label="Strength sessions per week, oldest to newest: ${vals.join(', ')}">${
          weeks.map((w, k) => `<div class="wk ${k === 5 ? 'cur' : ''}"><b>${vals[k]}</b><div class="bar" style="height:${Math.min(40, vals[k] * 13)}px"></div><span>${k === 5 ? 'now' : fmt(w).replace(/^\w+,\s*/, '')}</span></div>`).join('')
        }</div>
      </section>

      ${due.length ? `<section class="card"><h2>Next-day check-in</h2>
        <p class="fine">Did stiffness or soreness settle within 24 hours?</p>
        ${due.map(l => `<div><strong>${esc(fmt(l.date))} — ${esc(P.types[l.type])}</strong>${followUpHTML(l, 'due')}</div>`).join('<hr>')}
      </section>` : ''}

      <h2>Recent sessions</h2>
      ${logs.length ? logs.slice(0, state.histLimit).map(logCardHTML).join('') : '<p class="note">Nothing logged yet. Head to the Log tab — it takes about a minute.</p>'}
      ${logs.length > state.histLimit ? '<div class="btnrow"><button type="button" class="btn" data-act="histMore">Show more</button></div>' : ''}`;
  }

  /* ---------- Guide tab ---------- */

  // Draws the Guide tab: reference material only, all read from program.js.
  // Nothing here changes `state`, so it's a pure "data in -> HTML out" function.
  function renderGuide() {
    $('#view-guide').innerHTML = `
      <section class="card"><h2>${esc(P.silbernagel.name)}</h2><ul>${P.silbernagel.bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul></section>
      <section class="card note danger"><h2>Medical red flags</h2>
        <p>Stop and consult a doctor / PT for:</p><ul>${P.redFlags.map(b => `<li>${esc(b)}</li>`).join('')}</ul>
        <p class="fine">General information, not medical advice.</p></section>
      <h2>12-week phases</h2>
      ${P.phases.map(p => `<section class="card"><h3>Weeks ${p.weeks[0]}–${p.weeks[1]}: ${esc(p.name)}</h3><ul>${p.bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul></section>`).join('')}
      <section class="card"><h3>${esc(P.minDose.name)}</h3><ul>${P.minDose.bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul></section>
      ${warmupHTML(false)}
      ${['A', 'B'].map(k => {
        const w = P.workouts[k];
        return `<h2>${esc(w.title)} — ${esc(w.subtitle)}</h2>` + w.exercises.map((ex, n) =>
          `<details class="card cues"><summary>${n + 1}. ${esc(ex.name)} <span class="fine">&nbsp;${esc(ex.dose)} · ${esc(ex.target)}</span></summary>${cuesHTML(ex)}</details>`).join('');
      }).join('')}`;
  }

  /* ---------- Data tab ---------- */

  // Draws the Data tab: export/import buttons, plan start date, the calendar
  // reminder form (pre-filled from saved settings), and the erase button.
  function renderData() {
    const s = state.settings;
    // Reminder days are numbers 0=Sun ... 6=Sat. Default: Mon, Wed, Fri.
    const days = Array.isArray(s.icsDays) ? s.icsDays : [1, 3, 5];
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    // Pre-fill the tracker URL with this page's address (only when served over
    // http/https; from a local file it would be a useless file:// path).
    const defaultUrl = /^https?:/.test(location.href) ? new URL('./', location.href).href : '';
    $('#view-data').innerHTML = `
      <section class="card"><h2>Your data</h2>
        <p>${state.logs.length} session${state.logs.length === 1 ? '' : 's'} stored on this device only. Export regularly — clearing browser data erases them.</p>
        <div class="btnrow">
          <button type="button" class="btn" data-act="exportJson">Export JSON</button>
          <button type="button" class="btn" data-act="exportCsv">Export CSV</button>
          <button type="button" class="btn" data-act="importBtn">Import JSON</button>
          <input type="file" id="importFile" accept=".json,application/json" hidden>
        </div>
        <p class="fine"><strong>iPhone tip:</strong> Safari can erase a website's data after ~7 days without a visit. Use <em>Share → Add to Home Screen</em> to avoid that. Note the Home Screen app has its <em>own</em> separate storage from Safari, so install it first, then log there. To move data from Safari, export in Safari and import in the app.</p>
        <p class="fine">Import merges by session id; matching sessions are overwritten. To let the morning reminder alternate A/B automatically, commit an exported file as <code>data/logs.json</code>.</p>
      </section>

      <section class="card"><h2>Plan start date</h2>
        <label>First day of Week 1 <input type="date" id="f-start" value="${esc(s.startDate || '')}"></label>
        <p class="fine">Optional. Auto-selects the program week when you open the app, and starts the reminders.</p>
      </section>

      <section class="card"><h2>Calendar reminders (.ics)</h2>
        <p>Recurring morning reminders for Apple Calendar / Google Calendar. They use <strong>floating local time</strong>, so they fire at the same clock time through daylight saving changes.</p>
        <div class="lbl" id="lbl-days">Days</div>
        <div class="days" role="group" aria-labelledby="lbl-days">${
          dayNames.map((n, k) => `<label><input type="checkbox" class="ics-day" value="${k}" ${days.includes(k) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
        <div class="grid2" style="margin-top:.6rem">
          <label>Time <input type="time" id="ics-time" value="${esc(s.icsTime || '07:00')}"></label>
          <label>Starts on/after <input type="date" id="ics-start" value="${esc(validDate(s.startDate) ? s.startDate : today())}"></label>
        </div>
        <label style="margin-top:.6rem">Tracker URL (goes in the event notes) <input type="url" id="ics-url" value="${esc(s.icsUrl || defaultUrl)}" placeholder="https://you.github.io/workout-tracker/"></label>
        <div class="btnrow"><button type="button" class="btn primary" data-act="ics">Download .ics reminders</button></div>
        <p class="fine">Creates 12 weeks of events. Open the file on your phone/computer to add them.</p>
      </section>

      <section class="card"><h2>Danger zone</h2>
        <div class="btnrow"><button type="button" class="btn danger" data-act="wipe">Erase all sessions</button></div></section>`;
  }

  /* ---------- export / import ---------- */

  // Classic browser download: wrap the text in a Blob (an in-memory file), make a
  // temporary link to it, "click" the link, then clean up.
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    // Release the temporary URL a moment later, after the download has started.
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // On phones, the share sheet ("Save to Files", AirDrop, email…) is far more reliable than
  // a blob download, especially from an installed home-screen app. Desktop uses a download.
  // Both paths record today's date as the "last backup" (used by the backup reminder).
  function deliver(name, text, type) {
    const done = () => { state.settings.lastExport = today(); persistSettings(); if (state.tab === 'history') renderHistory(); };
    const file = new File([text], name, { type });
    // Use the share sheet only if the browser supports sharing files AND the
    // device is touch-first (`pointer: coarse` = finger, not mouse).
    const canShare = navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches;
    if (!canShare) { download(name, text, type); done(); return; }
    navigator.share({ files: [file], title: name })
      .then(done)
      // If you simply cancelled the share sheet ('AbortError') do nothing.
      // For any other failure, fall back to a normal download.
      .catch(err => { if (err && err.name !== 'AbortError') { download(name, text, type); done(); } });
  }

  // "Export JSON": a complete backup that can be re-imported later.
  // Sessions are written oldest-first, nicely indented (the `null, 2` part).
  function exportJson() {
    const data = { version: 1, exportedAt: new Date().toISOString(), logs: sortedLogs().reverse() };
    deliver(`workout-log-${today()}.json`, JSON.stringify(data, null, 2), 'application/json');
  }

  // "Export CSV": a spreadsheet-friendly table, one row per exercise per session.
  function exportCsv() {
    // Formats one value as a CSV cell. Two safety rules:
    //  1. Text starting with = + - @ could be run as a formula by Excel/Sheets,
    //     so we prefix an apostrophe to make it plain text.
    //  2. Cells containing commas, quotes or line breaks get wrapped in "quotes",
    //     with any inner quote doubled.
    const cell = v => {
      let s = v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    // Column names for the first row. Joint columns are generated from JOINTS.
    const head = ['date', 'program_week', 'session_type', 'base_workout', 'habit_anchor', 'exercise', 'sets', 'reps', 'load', 'rir',
      'extra_sets', 'extra_reps', 'walk_minutes', ...JOINTS.flatMap(j => [j.id, `${j.id}_sharp_or_swelling`]), 'followup_24h', 'notes'];
    const rows = [head];
    // Oldest session first. Each session's values that repeat on every row
    // (date, joints, notes...) are split into `base` (left side) and `tail` (right side).
    [...sortedLogs()].reverse().forEach(l => {
      const jc = JOINTS.flatMap(j => [l.joints[j.id].score, l.joints[j.id].flag ? 'yes' : 'no']);
      const tail = [l.walkMin, ...jc, l.followUp ? FOLLOWUPS[l.followUp] : '', l.notes];
      const base = [l.date, l.week, P.types[l.type], l.base || '', l.anchor];
      // Sessions with no exercises (walks) still get one row, with blank exercise columns.
      if (!l.exercises.length) rows.push([...base, '', '', '', '', '', '', '', ...tail]);
      l.exercises.forEach(e => rows.push([...base, e.name, e.sets, e.reps, e.load, e.rir, e.sets2 ?? '', e.reps2 ?? '', ...tail]));
    });
    // '\ufeff' is an invisible "byte order mark" that makes Excel read the file as UTF-8.
    deliver(`workout-log-${today()}.csv`, '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n', 'text/csv');
  }

  // Merges a list of sessions (from an imported file or data/logs.json) into
  // `state.logs`. Each one is cleaned first. A session with an id we already
  // have replaces it; otherwise it's added. Returns counts for the toast message.
  function mergeLogs(arr) {
    let added = 0, updated = 0, skipped = 0;
    arr.forEach(raw => {
      const c = cleanLog(raw);
      if (!c) { skipped++; return; }
      const i = state.logs.findIndex(l => l.id === c.id);
      if (i >= 0) { state.logs[i] = c; updated++; } else { state.logs.push(c); added++; }
    });
    persistLogs();
    return { added, updated, skipped };
  }

  // Reads the file chosen with "Import JSON". Accepts either our export format
  // ({ logs: [...] }) or a plain array of sessions.
  function importFile(file) {
    if (!file) return;
    // Refuse anything over 5 MB; a real workout log is tiny.
    if (file.size > 5 * 1024 * 1024) return toast('That file is too large to be a workout log.');
    const fr = new FileReader();
    fr.onerror = () => toast('Couldn’t read that file.');
    // `onload` runs after the file has been read into memory as text.
    fr.onload = () => {
      let json;
      try { json = JSON.parse(fr.result); } catch { return toast('That file isn’t valid JSON.'); }
      const arr = Array.isArray(json) ? json : json && json.logs;
      if (!Array.isArray(arr)) return toast('No “logs” list found in that file.');
      const r = mergeLogs(arr);
      renderData(); renderHistory(); renderLog();
      toast(`Imported ${r.added} new, ${r.updated} updated${r.skipped ? `, ${r.skipped} skipped` : ''}.`);
    };
    fr.readAsText(file);
  }

  /* ---------- .ics ---------- */
  // An .ics file is a plain-text calendar file in the iCalendar format (RFC 5545).
  // Phones/computers open it and offer to add the events to your calendar.

  // Builds the text of a recurring-reminder calendar file.
  //   days  - array of weekday numbers (0=Sun ... 6=Sat)
  //   time  - "07:00" style text
  //   start - earliest date to begin, "YYYY-MM-DD"
  //   url   - tracker link to put in the event notes (may be empty)
  function buildICS({ days, time, start, url }) {
    // iCalendar's two-letter weekday codes, indexed by JavaScript's 0=Sunday.
    const codes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    const [hh, mm] = time.split(':').map(Number);

    // Find the first date on/after `start` that falls on one of the chosen days.
    // (A recurring event's first date must itself match its repeat rule.)
    let first = start;
    for (let k = 0; k < 7 && !days.includes(parse(first).getDay()); k++) first = addDays(first, 1);

    // Event start (`s`) and end (`e`, 45 minutes later) as Date objects.
    const s = parse(first); s.setHours(hh, mm, 0, 0);
    const e = new Date(s.getTime() + 45 * 60000);

    // Formats a Date as 20261202T070000 — with NO time-zone suffix. That's the
    // "floating time" trick: the reminder fires at 7:00 on whatever clock your
    // device shows, so daylight-saving changes never shift it.
    const local = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

    // "Now" in UTC (the trailing Z), required by the DTSTAMP field.
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

    // Escapes text for a calendar field: drop non-ASCII characters (keeps line
    // folding simple), and put a backslash before backslashes, semicolons, commas.
    const text = v => v.replace(/[^\x20-\x7E]/g, '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');

    // The note shown inside the event. The two-character sequence \n is how
    // iCalendar writes a line break inside text.
    const desc = `${url ? 'Open the tracker: ' + url + '\\n' : ''}Check the tracker for today's workout (A or B). Keep it smooth, stop 1-3 RIR, and check next-day joint response.`;

    // Calendar lines must be at most 75 characters. Longer lines are "folded":
    // split, with each continuation line starting with a single space.
    const fold = line => { const out = []; let l = line; while (l.length > 74) { out.push(l.slice(0, 74)); l = ' ' + l.slice(74); } out.push(l); return out.join('\r\n'); };

    // The file itself, one line per array item.
    //  RRULE = repeat rule: weekly, on the chosen days, for 12 weeks
    //          (number of days per week x 12 occurrences in total).
    //  VALARM = the pop-up alert, firing at the event start (PT0M = 0 minutes).
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Home Strength Tracker//EN', 'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT', `UID:${uid()}@workout-tracker`, `DTSTAMP:${stamp}`,
      `DTSTART:${local(s)}`, `DTEND:${local(e)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${[...days].sort().map(d => codes[d]).join(',')};COUNT=${days.length * 12}`,
      'SUMMARY:Strength workout (A/B)',
      // `text()` doubled the backslash of our \n, so the .replace() turns it back
      // into a single \n line-break marker.
      `DESCRIPTION:${text(desc).replace(/\\\\n/g, '\\n')}`,
      ...(url ? [`URL:${url.replace(/[^\x21-\x7E]/g, '')}`] : []),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Workout time', 'TRIGGER:PT0M', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ];
    // Calendar files use Windows-style line endings (\r\n).
    return lines.map(fold).join('\r\n') + '\r\n';
  }

  // Runs when you tap "Download .ics reminders": reads the form, checks it,
  // remembers your choices, builds the file and downloads it.
  function downloadICS() {
    // Collect the numbers of all ticked weekday checkboxes.
    const days = [...document.querySelectorAll('.ics-day:checked')].map(c => Number(c.value));
    const time = $('#ics-time').value;
    const start = $('#ics-start').value;
    let url = $('#ics-url').value.trim().slice(0, 300);
    if (!days.length) return toast('Pick at least one day.');
    if (!/^\d{2}:\d{2}$/.test(time)) return toast('Pick a reminder time.');
    if (!validDate(start)) return toast('Pick a start date.');
    // Only allow real web links (blocks things like javascript: URLs).
    if (url && !/^https?:\/\//i.test(url)) url = '';
    // Save the choices so the form is pre-filled next time.
    Object.assign(state.settings, { icsDays: days, icsTime: time, icsUrl: url });
    persistSettings();
    download('workout-reminders.ics', buildICS({ days, time, start, url }), 'text/calendar');
    toast('Reminders downloaded — open the file to add them.');
  }

  /* ---------- tabs ---------- */

  // Maps a tab name to the function that draws it. To add a new tab: write a
  // render function, add it here, add a <section id="view-NAME"> and a nav
  // button with data-tab="NAME" in index.html.
  const RENDER = { log: renderLog, history: renderHistory, guide: renderGuide, data: renderData };

  // Shows one tab and hides the others, highlights its nav button, and redraws it
  // so it always shows fresh data.
  function switchTab(t) {
    state.tab = t;
    // The HTML `hidden` attribute hides an element.
    Object.keys(RENDER).forEach(k => { $(`#view-${k}`).hidden = k !== t; });
    document.querySelectorAll('.tabs button').forEach(b => {
      if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    RENDER[t]();
    window.scrollTo(0, 0);
  }

  /* ---------- events ---------- */
  // EVENT DELEGATION: instead of attaching a listener to every button (which
  // we'd have to redo after every redraw), we attach ONE listener to the whole
  // page. When anything is clicked, we look for the nearest element that has a
  // `data-act` (action) or `data-tab` attribute and act on it. That's why the
  // buttons built above carry attributes like data-act="save".

  document.addEventListener('click', e => {
    // `closest` walks up from the tapped element to find an ancestor (or itself)
    // matching the selector — so tapping text inside a button still counts.
    const t = e.target.closest('[data-act],[data-tab]');
    if (!t) return;
    // Nav-bar buttons carry data-tab.
    if (t.dataset.tab) return switchTab(t.dataset.tab);

    // Handy shortcuts used by several actions below:
    //   d  - the draft;  i - exercise row number (from data-i);  ex - that exercise
    const d = state.draft;
    const i = Number(t.dataset.i);
    const ex = d.exercises[i];

    // Jump to the code for whichever action was tapped.
    switch (t.dataset.act) {
      // Session-type chips: rebuild the exercise list (unless already selected).
      case 'type': if (t.dataset.val !== d.type) rebuild(t.dataset.val, d.base); break;
      // "Based on A / B" chips for Minimum-Dose sessions.
      case 'base': if (t.dataset.val !== d.base) rebuild('MIN', t.dataset.val); break;

      // Habit-anchor chip: tap to select, tap again to clear. Also updates the
      // text box and the other chips' highlight.
      case 'anchor': {
        d.anchor = d.anchor === t.dataset.val ? '' : t.dataset.val;
        $('#f-anchor').value = d.anchor;
        t.parentElement.querySelectorAll('[aria-pressed]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.val === d.anchor)));
        persistDraft(); break;
      }

      // The − / + buttons: add data-d (-1 or +1) to the field, keep it in 0..999,
      // and update the number box next to the button.
      case 'step': {
        const v = Math.max(0, Math.min(999, (parseInt(ex[t.dataset.f], 10) || 0) + Number(t.dataset.d)));
        ex[t.dataset.f] = String(v);
        t.parentElement.querySelector('input').value = v;
        touch(); break;
      }

      // Load chips. "Other" reveals the custom text box; any preset hides it.
      case 'load': {
        const inp = t.closest('.ex').querySelector('.custom-load');
        if (t.dataset.val === 'other') {
          // If a preset was selected, clear it so the box starts empty.
          if (PRESETS.includes(ex.load)) ex.load = '';
          inp.hidden = false; inp.value = ex.load; inp.focus();
        } else { ex.load = t.dataset.val; inp.hidden = true; }
        setPressed(t); touch(); break;
      }

      // RIR chips.
      case 'rir': ex.rir = t.dataset.val; setPressed(t); touch(); break;

      // Joint score chips (0-6). Only highlights the number chips, not the flag chip.
      case 'joint': {
        const j = t.dataset.j;
        d.joints[j].score = Number(t.dataset.val);
        t.parentElement.querySelectorAll('[data-act=joint]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
        updateJointAlert(j); persistDraft(); break;
      }

      // "Sharp pinch / swelling" flag: toggles on/off.
      case 'flag': {
        const j = t.dataset.j;
        d.joints[j].flag = !d.joints[j].flag;
        t.setAttribute('aria-pressed', String(d.joints[j].flag));
        updateJointAlert(j); persistDraft(); break;
      }

      case 'copyPrev': copyPrevious(); break;
      case 'save': saveDraft(); break;

      // "Cancel edit": throw away the edited draft and start a fresh one.
      case 'cancelEdit': state.editing = false; state.draft = newDraft(); persistDraft(); renderLog(); break;

      case 'edit': editLog(t.dataset.id); break;

      // Delete a saved session (asks first, since it can't be undone).
      case 'del': {
        const l = state.logs.find(x => x.id === t.dataset.id);
        if (l && confirm(`Delete the ${fmt(l.date)} ${P.types[l.type]} session? This can’t be undone.`)) {
          state.logs = state.logs.filter(x => x !== l); persistLogs(); renderHistory(); toast('Deleted.');
        }
        break;
      }

      // 24-hour follow-up buttons. Tapping the selected one again clears it.
      case 'followup': {
        const l = state.logs.find(x => x.id === t.dataset.id);
        if (!l) break;
        l.followUp = l.followUp === t.dataset.val ? null : t.dataset.val;
        persistLogs(); renderHistory();
        if (l.followUp === 'worse') toast('Noted. Next time: drop a load step, cut a set or two, and let it settle.');
        else if (l.followUp === 'stiff') toast('Noted. Hold the same loads next time.');
        break;
      }

      // "Show more" on the history list: reveal 20 more sessions.
      case 'histMore': state.histLimit += 20; renderHistory(); break;

      case 'exportJson': exportJson(); break;
      case 'exportCsv': exportCsv(); break;
      // The visible "Import JSON" button forwards the tap to the hidden file picker.
      case 'importBtn': $('#importFile').click(); break;
      case 'ics': downloadICS(); break;

      // Erase everything (after a confirmation).
      case 'wipe':
        if (confirm(`Erase all ${state.logs.length} sessions from this device? Export first if you want a backup.`)) {
          state.logs = []; persistLogs(); renderData(); toast('All sessions erased.');
        }
        break;
    }
  });

  // Handles typing/changing in form fields (as opposed to tapping buttons).
  // It works out which field was edited from its `id` or `data-` attributes and
  // copies the new value into the draft (or settings), then saves.
  function onField(e) {
    const t = e.target, d = state.draft;
    if (t.id === 'f-date') { d.date = t.value; persistDraft(); }
    else if (t.id === 'f-anchor') {
      // Typing in the anchor box also keeps the suggestion chips' highlight in sync.
      d.anchor = t.value;
      document.querySelectorAll('[data-act=anchor]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.val === d.anchor)));
      persistDraft();
    }
    else if (t.id === 'f-notes') { d.notes = t.value; persistDraft(); }
    else if (t.id === 'f-walk') { d.walkMin = t.value.slice(0, 4); persistDraft(); }
    else if (t.id === 'f-start') {
      state.settings.startDate = validDate(t.value) ? t.value : ''; persistSettings();
    }
    // Any other field with data-f (field name) and data-i (exercise number) is
    // an exercise input: sets/reps boxes (digits only, max 3) or the custom load text.
    else if (t.dataset.f && t.dataset.i !== undefined && d.exercises[+t.dataset.i]) {
      d.exercises[+t.dataset.i][t.dataset.f] = t.dataset.f === 'load' ? t.value.slice(0, 30) : t.value.replace(/\D/g, '').slice(0, 3);
      touch();
    }
  }
  // 'input' fires on every keystroke.
  document.addEventListener('input', onField);

  // Hide the fixed tab bar while typing so it doesn't sit on top of the soft keyboard.
  // (The CSS rule `body.typing .tabs { display: none }` does the hiding.)
  // TYPING lists the kinds of fields that open the on-screen keyboard.
  const TYPING = 'input:not([type=checkbox]):not([type=file]):not([type=date]):not([type=time]), textarea';
  document.addEventListener('focusin', e => { if (e.target.matches(TYPING)) document.body.classList.add('typing'); });
  document.addEventListener('focusout', () => document.body.classList.remove('typing'));

  // 'change' fires when a field is committed (dropdown chosen, file picked, ...).
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'f-week') {
      // Week dropdown: if you haven't edited the exercises, re-apply that
      // phase's defaults; if you have, leave your edits alone and say so.
      const d = state.draft;
      d.week = Number(t.value);
      if (!d.touched && STRENGTH.includes(d.type)) d.exercises = buildExercises(d.type, d.base, d.week);
      else if (d.touched && STRENGTH.includes(d.type)) toast('Week changed — your edited exercises were left as they are.');
      persistDraft(); renderLog();
    // File picker: import the chosen file, then clear the picker so choosing the
    // same file again still triggers this event.
    } else if (t.id === 'importFile') { importFile(t.files[0]); t.value = ''; }
    // Everything else (date pickers etc.) is handled like typing.
    else onField(e);
  });

  /* ---------- init ---------- */
  // Runs once when the page loads: restore saved data, then draw the first screen.
  function init() {
    // Fill in the red-flag list in the banner at the top of every page.
    $('#redflagList').innerHTML = P.redFlags.map(r => `<li>${esc(r)}</li>`).join('');

    // `firstRun` = we've never saved anything in this browser before.
    // (getItem returns null when the key doesn't exist.)
    let firstRun = false;
    try { firstRun = localStorage.getItem(LS.logs) === null; } catch { /* storage blocked */ }

    // Load saved sessions, cleaning each one and dropping any that are invalid.
    const stored = read(LS.logs, []);
    state.logs = (Array.isArray(stored) ? stored : []).map(cleanLog).filter(Boolean);

    // Load settings (must be a plain object, otherwise start empty).
    const st = read(LS.settings, {});
    state.settings = st && typeof st === 'object' ? st : {};

    // Restore an unfinished draft if it's from today, or if you'd already edited
    // it (so a phone reload mid-workout doesn't lose your numbers). Otherwise
    // start a fresh draft.
    const sd = read(LS.draft, null);
    const c = sd && cleanLog(sd);
    if (c && (sd.touched || sd.date === today())) {
      // `cleanLog` always invents an id/createdAt, so for brand-new drafts we
      // put them back to null (a real id means "editing a saved session").
      state.draft = { ...c, base: c.base || 'A', id: sd.id ? c.id : null, createdAt: sd.createdAt || null, touched: !!sd.touched };
      state.editing = !!sd.id && state.logs.some(l => l.id === sd.id);
      // The session being edited no longer exists (e.g. deleted/erased): treat as new.
      if (sd.id && !state.editing) state.draft.id = null;
    } else {
      state.draft = newDraft();
    }

    // Draw the first screen.
    switchTab('log');

    // Ask the browser not to evict our data under storage pressure (best effort; may be ignored).
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

    // On the very first visit, load any sessions found in data/logs.json (handy
    // for seeding a new device). It's skipped later so deleted sessions don't return.
    if (firstRun) {
      persistLogs();
      fetch('data/logs.json', { cache: 'no-store' }).then(r => (r.ok ? r.json() : null)).then(j => {
        const arr = Array.isArray(j) ? j : j && j.logs;
        if (Array.isArray(arr) && arr.length) {
          const r = mergeLogs(arr);
          if (r.added) { toast(`Loaded ${r.added} sessions from data/logs.json.`); RENDER[state.tab](); }
        }
      }).catch(() => { /* offline or file:// — ignore */ });
    }

    // Register the service worker (sw.js), which caches the app so it opens
    // offline. Only works over http(s), not when opened from a local file.
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* optional */ });
    }
  }

  // Start the app.
  init();
})();
