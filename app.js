/* Home Strength Tracker — state, logging, history, export/import, .ics reminders.
   All data lives in this browser's localStorage; nothing is sent anywhere. */
(() => {
  'use strict';

  const P = PROGRAM;
  const LS = { logs: 'wt.logs.v1', draft: 'wt.draft.v1', settings: 'wt.settings.v1' };
  const PRESETS = ['BW', '15 lb', '20 lb'];
  const RIRS = ['1', '2', '3', '3+'];
  const ANCHORS = ['Post-Coffee', 'After Bedtime', 'Lunch Break'];
  const STRENGTH = ['A', 'B', 'MIN'];
  const JOINTS = [
    { id: 'shoulder', label: 'Left Shoulder / Scapula', short: 'L shoulder', hint: 'Catching, pinching, winging, or upper-trap shrugging' },
    { id: 'knee', label: 'Left Knee', short: 'L knee', hint: 'Ache, warmth, or swelling' },
    { id: 'hip', label: 'Front Hip / Hip Flexors', short: 'Front hip', hint: 'Pinching or tightness' },
    { id: 'back', label: 'Lower Back', short: 'Low back', hint: 'Ache or stiffness' },
  ];
  const FOLLOWUPS = {
    settled: 'Settled / Good',
    stiff: 'Slightly Stiff — Hold Load',
    worse: 'Worse / Swelling — Deload Next Time',
  };
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  const state = { logs: [], draft: null, settings: {}, tab: 'log', histLimit: 20, editing: false };

  /* ---------- tiny helpers ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

  const toStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const today = () => toStr(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return toStr(d); };
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
  const mondayOf = s => { const d = parse(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return toStr(d); };
  const fmt = s => parse(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const validDate = s => typeof s === 'string' && DATE_RE.test(s) && toStr(parse(s)) === s;

  let storageWarned = false;
  function read(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch {
      if (!storageWarned) { storageWarned = true; toast('Browser storage is unavailable — export your data often.'); }
      return false;
    }
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3800);
  }

  /* ---------- sanitising (used for storage reads AND imports) ---------- */
  const str = (v, n = 200) => (typeof v === 'string' || typeof v === 'number') ? String(v).slice(0, n) : '';
  const num = (v, min, max, fb) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fb; };

  function cleanLog(r) {
    if (!r || typeof r !== 'object' || !validDate(r.date) || !P.types[r.type]) return null;
    const joints = {};
    JOINTS.forEach(j => {
      const v = (r.joints && r.joints[j.id]) || {};
      joints[j.id] = { score: num(v.score, 0, 6, 0), flag: v.flag === true };
    });
    const exercises = (Array.isArray(r.exercises) ? r.exercises : []).slice(0, 20).map(e => {
      e = e || {};
      const o = {
        key: str(e.key, 40), name: str(e.name, 120),
        sets: num(e.sets, 0, 99, 0), reps: str(e.reps, 6),
        load: str(e.load, 30), rir: RIRS.includes(String(e.rir)) ? String(e.rir) : '',
      };
      if (e.sets2 != null || e.reps2 != null) { o.sets2 = num(e.sets2, 0, 99, 0); o.reps2 = str(e.reps2, 6); }
      return o;
    });
    return {
      id: str(r.id, 60) || uid(),
      createdAt: str(r.createdAt, 40) || new Date().toISOString(),
      date: r.date,
      week: num(r.week, 1, 12, 1),
      type: r.type,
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
  const phaseOf = w => P.phases.find(p => w >= p.weeks[0] && w <= p.weeks[1]) || P.phases[0];

  function buildExercises(type, base, week) {
    if (!STRENGTH.includes(type)) return [];
    const ph = phaseOf(week);
    let list = P.workouts[type === 'MIN' ? base : type].exercises;
    if (type === 'MIN') list = list.slice(0, 4);
    return list.map(ex => {
      const o = {
        key: ex.id, name: ex.name,
        sets: type === 'MIN' ? 2 : (ph.id === 1 ? Math.min(ex.sets, 3) : ex.sets),
        reps: String(ex.reps[0]),
        load: ex.loads[ph.id - 1],
        rir: ph.id === 1 ? '3' : ex.rir,
      };
      if (ex.extra) { o.sets2 = ex.extra.sets; o.reps2 = String(ex.extra.reps[0]); }
      return o;
    });
  }

  const blankJoints = () => Object.fromEntries(JOINTS.map(j => [j.id, { score: 0, flag: false }]));

  const sortedLogs = () => [...state.logs].sort((a, b) =>
    b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  function nextWorkout() {
    const last = sortedLogs().find(l => STRENGTH.includes(l.type));
    if (!last) return 'A';
    const kind = last.type === 'MIN' ? last.base : last.type;
    return kind === 'A' ? 'B' : 'A';
  }

  function initialWeek() {
    const sd = state.settings.startDate;
    if (validDate(sd)) return Math.min(12, Math.max(1, Math.floor(daysBetween(sd, today()) / 7) + 1));
    return num(state.settings.week, 1, 12, 1);
  }

  function newDraft() {
    const type = nextWorkout();
    const week = initialWeek();
    return {
      id: null, createdAt: null, date: today(), week, type, base: 'A', anchor: '',
      exercises: buildExercises(type, 'A', week), walkMin: '',
      joints: blankJoints(), notes: '', touched: false,
    };
  }

  const persistLogs = () => write(LS.logs, state.logs);
  const persistDraft = () => write(LS.draft, state.draft);
  const persistSettings = () => write(LS.settings, state.settings);
  const touch = () => { state.draft.touched = true; persistDraft(); };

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
  function cuesHTML(ex) {
    const how = ex.how.length > 1
      ? `<ul>${ex.how.map(h => `<li>${esc(h)}</li>`).join('')}</ul>`
      : `<p>${esc(ex.how[0])}</p>`;
    return `<div class="body"><strong>How to do it</strong>${how}<div class="guard"><strong>Focus &amp; guardrails:</strong> ${esc(ex.focus)}</div></div>`;
  }

  function warmupHTML(open) {
    return `<details class="card cues" ${open ? 'open' : ''}><summary>5-Minute Dynamic Warm-Up</summary><ol>${
      P.warmup.map(w => `<li><strong>${esc(w.name)}</strong> <em>(${esc(w.dose)})</em>${cuesHTML(w)}</li>`).join('')
    }</ol></details>`;
  }

  function phaseHTML(week) {
    const ph = phaseOf(week);
    return `<details class="cues"><summary>Phase ${ph.id}: ${esc(ph.name)} — rules</summary><div class="body"><ul>${
      ph.bullets.map(b => `<li>${esc(b)}</li>`).join('')}</ul></div></details>`;
  }

  const chip = (label, attrs, pressed, cls = '') =>
    `<button type="button" class="chip ${cls}" ${attrs} aria-pressed="${pressed}">${esc(label)}</button>`;

  /* ---------- Log tab ---------- */
  function jointAlert(j) {
    const v = state.draft.joints[j];
    if (v.flag || v.score >= 6) {
      return ['danger', 'Painful or flagged — stop the movements that provoke it today. Swelling, warmth, sharp pinching, or catching → see the red-flag list and consider a doctor/PT.'];
    }
    if (v.score >= 1) return ['ok', 'Mild is fine if it stays ≤5/10, isn’t worsening, and settles within 24 h.'];
    return ['ok', ''];
  }
  function updateJointAlert(j) {
    const el = $(`#jalert-${j}`);
    if (!el) return;
    const [cls, msg] = jointAlert(j);
    el.className = `jalert ${cls}`;
    el.textContent = msg;
  }

  function stepperHTML(i, f, label, val) {
    const id = `ex-${i}-${f}`;
    return `<div class="stepper"><span id="${id}-l">${esc(label)}</span><div class="ctl">
      <button type="button" data-act="step" data-i="${i}" data-f="${f}" data-d="-1" aria-label="Decrease ${esc(label)}">−</button>
      <input type="number" inputmode="numeric" min="0" max="999" data-i="${i}" data-f="${f}" value="${esc(val)}" aria-labelledby="${id}-l">
      <button type="button" data-act="step" data-i="${i}" data-f="${f}" data-d="1" aria-label="Increase ${esc(label)}">+</button>
    </div></div>`;
  }

  function exerciseHTML(e, i) {
    const def = P.byId[e.key];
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

  function carryOverHTML() {
    const last = sortedLogs().find(l => STRENGTH.includes(l.type));
    if (!last || !last.followUp || last.followUp === 'settled') return '';
    if (last.followUp === 'worse') {
      return `<div class="note danger"><strong>Deload today.</strong> Your last session (${esc(fmt(last.date))}) was marked “Worse / Swelling.” Drop a load step and cut 1–2 sets, keep RIR at 3+. If swelling or warmth persists, see a doctor/PT.</div>`;
    }
    return `<div class="note warn"><strong>Hold load.</strong> Your last session (${esc(fmt(last.date))}) left you slightly stiff — repeat the same loads, don’t progress yet.</div>`;
  }

  function stripHTML() {
    const wc = weekCounts().get(mondayOf(today())) || { count: 0 };
    return `<div class="note"><strong>This week:</strong> ${wc.count}/3 strength sessions · <strong>Next up:</strong> Workout ${nextWorkout()}</div>`;
  }

  function renderLog() {
    const d = state.draft;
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

  function updateBadge() {
    const ph = phaseOf(state.draft.week);
    $('#weekBadge').textContent = `Week ${state.draft.week} · ${ph.short}`;
  }

  /* ---------- Log tab actions ---------- */
  function setPressed(btn) {
    btn.parentElement.querySelectorAll('[aria-pressed]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
  }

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

  function copyPrevious() {
    const d = state.draft;
    const logs = sortedLogs().filter(l => l.id !== d.id);
    if (!STRENGTH.includes(d.type)) {
      const prev = logs.find(l => l.type === 'WALK');
      if (!prev) return toast('No previous walk logged yet.');
      d.walkMin = prev.walkMin; d.anchor = prev.anchor;
      persistDraft(); renderLog(); return toast('Copied last walk.');
    }
    const keys = new Set(d.exercises.map(e => e.key));
    const sameType = logs.find(l => l.type === d.type && l.exercises.some(e => keys.has(e.key)));
    const prev = sameType || logs.find(l => STRENGTH.includes(l.type) && l.exercises.some(e => keys.has(e.key)));
    if (!prev) return toast('No previous session with these exercises yet.');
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

  function saveDraft() {
    const d = state.draft;
    if (!validDate(d.date)) return toast('Pick a valid date first.');
    const existing = d.id && state.logs.find(l => l.id === d.id);
    const log = cleanLog({ ...d, id: d.id || uid(), createdAt: d.createdAt || new Date().toISOString(), followUp: existing ? existing.followUp : null });
    if (existing) state.logs[state.logs.indexOf(existing)] = log; else state.logs.push(log);
    persistLogs();
    state.settings.week = log.week; persistSettings();
    const flagged = JOINTS.some(j => log.joints[j.id].flag || log.joints[j.id].score >= 6);
    state.editing = false;
    state.draft = newDraft();
    persistDraft();
    renderLog();
    switchTab('history');
    toast(flagged ? 'Saved. A joint was flagged — take it easy and check the red-flag list.' : 'Saved. Remember tomorrow’s 24-hour check-in.');
  }

  function editLog(id) {
    const l = state.logs.find(x => x.id === id);
    if (!l) return;
    state.draft = { ...structuredClone(l), base: l.base || 'A', touched: true };
    state.editing = true;
    persistDraft(); renderLog(); switchTab('log');
  }

  /* ---------- History tab ---------- */
  function logCardHTML(l) {
    const pills = JOINTS.map(j => {
      const v = l.joints[j.id];
      if (!v.score && !v.flag) return '';
      const cls = v.flag || v.score >= 6 ? 'bad' : v.score >= 4 ? 'mid' : '';
      return `<span class="pill ${cls}">${esc(j.short)} ${v.score >= 6 ? '6+' : v.score}${v.flag ? ' · sharp/swelling' : ''}</span>`;
    }).join('') || '<span class="pill">Joints: all clear</span>';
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

  function followUpHTML(l, prefix = 'fu') {
    return `<div class="lbl" id="${prefix}-${esc(l.id)}">24-hour follow-up</div>
      <div class="fu" role="group" aria-labelledby="${prefix}-${esc(l.id)}">${
        Object.entries(FOLLOWUPS).map(([k, v]) => chip(v, `data-act="followup" data-id="${esc(l.id)}" data-val="${k}"`, l.followUp === k)).join('')
      }</div>`;
  }

  function renderHistory() {
    const counts = weekCounts();
    const thisMon = mondayOf(today());
    const cur = counts.get(thisMon) || { count: 0, min: 0 };
    const status = cur.count === 0 ? 'No sessions yet — aim for 2–3.'
      : cur.count === 1 ? 'One down — one more hits the 2-session minimum.'
      : cur.count === 2 ? 'Target met (2–3 per week). A third is optional.'
      : 'Full week — nicely done.';
    const minNote = cur.count > 0 && cur.min === cur.count ? ' <strong>Minimum-dose week</strong> — that’s fine on a disrupted week.' : '';
    const weeks = Array.from({ length: 6 }, (_, k) => addDays(thisMon, (k - 5) * 7));
    const vals = weeks.map(w => (counts.get(w) || { count: 0 }).count);

    const due = sortedLogs().filter(l => STRENGTH.includes(l.type) && !l.followUp && l.date < today() && l.date >= addDays(today(), -7));
    const logs = sortedLogs();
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
  function renderData() {
    const s = state.settings;
    const days = Array.isArray(s.icsDays) ? s.icsDays : [1, 3, 5];
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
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
  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // On phones, the share sheet ("Save to Files", AirDrop, email…) is far more reliable than
  // a blob download, especially from an installed home-screen app. Desktop uses a download.
  function deliver(name, text, type) {
    const done = () => { state.settings.lastExport = today(); persistSettings(); if (state.tab === 'history') renderHistory(); };
    const file = new File([text], name, { type });
    const canShare = navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer: coarse)').matches;
    if (!canShare) { download(name, text, type); done(); return; }
    navigator.share({ files: [file], title: name })
      .then(done)
      .catch(err => { if (err && err.name !== 'AbortError') { download(name, text, type); done(); } });
  }

  function exportJson() {
    const data = { version: 1, exportedAt: new Date().toISOString(), logs: sortedLogs().reverse() };
    deliver(`workout-log-${today()}.json`, JSON.stringify(data, null, 2), 'application/json');
  }

  function exportCsv() {
    // Prefix risky leading characters so spreadsheets don't treat notes as formulas.
    const cell = v => {
      let s = v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = ['date', 'program_week', 'session_type', 'base_workout', 'habit_anchor', 'exercise', 'sets', 'reps', 'load', 'rir',
      'extra_sets', 'extra_reps', 'walk_minutes', ...JOINTS.flatMap(j => [j.id, `${j.id}_sharp_or_swelling`]), 'followup_24h', 'notes'];
    const rows = [head];
    [...sortedLogs()].reverse().forEach(l => {
      const jc = JOINTS.flatMap(j => [l.joints[j.id].score, l.joints[j.id].flag ? 'yes' : 'no']);
      const tail = [l.walkMin, ...jc, l.followUp ? FOLLOWUPS[l.followUp] : '', l.notes];
      const base = [l.date, l.week, P.types[l.type], l.base || '', l.anchor];
      if (!l.exercises.length) rows.push([...base, '', '', '', '', '', '', '', ...tail]);
      l.exercises.forEach(e => rows.push([...base, e.name, e.sets, e.reps, e.load, e.rir, e.sets2 ?? '', e.reps2 ?? '', ...tail]));
    });
    deliver(`workout-log-${today()}.csv`, '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n', 'text/csv');
  }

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

  function importFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast('That file is too large to be a workout log.');
    const fr = new FileReader();
    fr.onerror = () => toast('Couldn’t read that file.');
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
  function buildICS({ days, time, start, url }) {
    const codes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
    const [hh, mm] = time.split(':').map(Number);
    let first = start;
    for (let k = 0; k < 7 && !days.includes(parse(first).getDay()); k++) first = addDays(first, 1);
    const s = parse(first); s.setHours(hh, mm, 0, 0);
    const e = new Date(s.getTime() + 45 * 60000);
    const local = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const text = v => v.replace(/[^\x20-\x7E]/g, '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,');
    const desc = `${url ? 'Open the tracker: ' + url + '\\n' : ''}Check the tracker for today's workout (A or B). Keep it smooth, stop 1-3 RIR, and check next-day joint response.`;
    const fold = line => { const out = []; let l = line; while (l.length > 74) { out.push(l.slice(0, 74)); l = ' ' + l.slice(74); } out.push(l); return out.join('\r\n'); };
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Home Strength Tracker//EN', 'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT', `UID:${uid()}@workout-tracker`, `DTSTAMP:${stamp}`,
      `DTSTART:${local(s)}`, `DTEND:${local(e)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${[...days].sort().map(d => codes[d]).join(',')};COUNT=${days.length * 12}`,
      'SUMMARY:Strength workout (A/B)',
      `DESCRIPTION:${text(desc).replace(/\\\\n/g, '\\n')}`,
      ...(url ? [`URL:${url.replace(/[^\x21-\x7E]/g, '')}`] : []),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Workout time', 'TRIGGER:PT0M', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ];
    return lines.map(fold).join('\r\n') + '\r\n';
  }

  function downloadICS() {
    const days = [...document.querySelectorAll('.ics-day:checked')].map(c => Number(c.value));
    const time = $('#ics-time').value;
    const start = $('#ics-start').value;
    let url = $('#ics-url').value.trim().slice(0, 300);
    if (!days.length) return toast('Pick at least one day.');
    if (!/^\d{2}:\d{2}$/.test(time)) return toast('Pick a reminder time.');
    if (!validDate(start)) return toast('Pick a start date.');
    if (url && !/^https?:\/\//i.test(url)) url = '';
    Object.assign(state.settings, { icsDays: days, icsTime: time, icsUrl: url });
    persistSettings();
    download('workout-reminders.ics', buildICS({ days, time, start, url }), 'text/calendar');
    toast('Reminders downloaded — open the file to add them.');
  }

  /* ---------- tabs ---------- */
  const RENDER = { log: renderLog, history: renderHistory, guide: renderGuide, data: renderData };
  function switchTab(t) {
    state.tab = t;
    Object.keys(RENDER).forEach(k => { $(`#view-${k}`).hidden = k !== t; });
    document.querySelectorAll('.tabs button').forEach(b => {
      if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    RENDER[t]();
    window.scrollTo(0, 0);
  }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-act],[data-tab]');
    if (!t) return;
    if (t.dataset.tab) return switchTab(t.dataset.tab);
    const d = state.draft;
    const i = Number(t.dataset.i);
    const ex = d.exercises[i];

    switch (t.dataset.act) {
      case 'type': if (t.dataset.val !== d.type) rebuild(t.dataset.val, d.base); break;
      case 'base': if (t.dataset.val !== d.base) rebuild('MIN', t.dataset.val); break;
      case 'anchor': {
        d.anchor = d.anchor === t.dataset.val ? '' : t.dataset.val;
        $('#f-anchor').value = d.anchor;
        t.parentElement.querySelectorAll('[aria-pressed]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.val === d.anchor)));
        persistDraft(); break;
      }
      case 'step': {
        const v = Math.max(0, Math.min(999, (parseInt(ex[t.dataset.f], 10) || 0) + Number(t.dataset.d)));
        ex[t.dataset.f] = String(v);
        t.parentElement.querySelector('input').value = v;
        touch(); break;
      }
      case 'load': {
        const inp = t.closest('.ex').querySelector('.custom-load');
        if (t.dataset.val === 'other') {
          if (PRESETS.includes(ex.load)) ex.load = '';
          inp.hidden = false; inp.value = ex.load; inp.focus();
        } else { ex.load = t.dataset.val; inp.hidden = true; }
        setPressed(t); touch(); break;
      }
      case 'rir': ex.rir = t.dataset.val; setPressed(t); touch(); break;
      case 'joint': {
        const j = t.dataset.j;
        d.joints[j].score = Number(t.dataset.val);
        t.parentElement.querySelectorAll('[data-act=joint]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
        updateJointAlert(j); persistDraft(); break;
      }
      case 'flag': {
        const j = t.dataset.j;
        d.joints[j].flag = !d.joints[j].flag;
        t.setAttribute('aria-pressed', String(d.joints[j].flag));
        updateJointAlert(j); persistDraft(); break;
      }
      case 'copyPrev': copyPrevious(); break;
      case 'save': saveDraft(); break;
      case 'cancelEdit': state.editing = false; state.draft = newDraft(); persistDraft(); renderLog(); break;
      case 'edit': editLog(t.dataset.id); break;
      case 'del': {
        const l = state.logs.find(x => x.id === t.dataset.id);
        if (l && confirm(`Delete the ${fmt(l.date)} ${P.types[l.type]} session? This can’t be undone.`)) {
          state.logs = state.logs.filter(x => x !== l); persistLogs(); renderHistory(); toast('Deleted.');
        }
        break;
      }
      case 'followup': {
        const l = state.logs.find(x => x.id === t.dataset.id);
        if (!l) break;
        l.followUp = l.followUp === t.dataset.val ? null : t.dataset.val;
        persistLogs(); renderHistory();
        if (l.followUp === 'worse') toast('Noted. Next time: drop a load step, cut a set or two, and let it settle.');
        else if (l.followUp === 'stiff') toast('Noted. Hold the same loads next time.');
        break;
      }
      case 'histMore': state.histLimit += 20; renderHistory(); break;
      case 'exportJson': exportJson(); break;
      case 'exportCsv': exportCsv(); break;
      case 'importBtn': $('#importFile').click(); break;
      case 'ics': downloadICS(); break;
      case 'wipe':
        if (confirm(`Erase all ${state.logs.length} sessions from this device? Export first if you want a backup.`)) {
          state.logs = []; persistLogs(); renderData(); toast('All sessions erased.');
        }
        break;
    }
  });

  function onField(e) {
    const t = e.target, d = state.draft;
    if (t.id === 'f-date') { d.date = t.value; persistDraft(); }
    else if (t.id === 'f-anchor') {
      d.anchor = t.value;
      document.querySelectorAll('[data-act=anchor]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.val === d.anchor)));
      persistDraft();
    }
    else if (t.id === 'f-notes') { d.notes = t.value; persistDraft(); }
    else if (t.id === 'f-walk') { d.walkMin = t.value.slice(0, 4); persistDraft(); }
    else if (t.id === 'f-start') {
      state.settings.startDate = validDate(t.value) ? t.value : ''; persistSettings();
    }
    else if (t.dataset.f && t.dataset.i !== undefined && d.exercises[+t.dataset.i]) {
      d.exercises[+t.dataset.i][t.dataset.f] = t.dataset.f === 'load' ? t.value.slice(0, 30) : t.value.replace(/\D/g, '').slice(0, 3);
      touch();
    }
  }
  document.addEventListener('input', onField);

  // Hide the fixed tab bar while typing so it doesn't sit on top of the soft keyboard.
  const TYPING = 'input:not([type=checkbox]):not([type=file]):not([type=date]):not([type=time]), textarea';
  document.addEventListener('focusin', e => { if (e.target.matches(TYPING)) document.body.classList.add('typing'); });
  document.addEventListener('focusout', () => document.body.classList.remove('typing'));

  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'f-week') {
      const d = state.draft;
      d.week = Number(t.value);
      if (!d.touched && STRENGTH.includes(d.type)) d.exercises = buildExercises(d.type, d.base, d.week);
      else if (d.touched && STRENGTH.includes(d.type)) toast('Week changed — your edited exercises were left as they are.');
      persistDraft(); renderLog();
    } else if (t.id === 'importFile') { importFile(t.files[0]); t.value = ''; }
    else onField(e);
  });

  /* ---------- init ---------- */
  function init() {
    $('#redflagList').innerHTML = P.redFlags.map(r => `<li>${esc(r)}</li>`).join('');

    let firstRun = false;
    try { firstRun = localStorage.getItem(LS.logs) === null; } catch { /* storage blocked */ }
    const stored = read(LS.logs, []);
    state.logs = (Array.isArray(stored) ? stored : []).map(cleanLog).filter(Boolean);
    const st = read(LS.settings, {});
    state.settings = st && typeof st === 'object' ? st : {};

    const sd = read(LS.draft, null);
    const c = sd && cleanLog(sd);
    if (c && (sd.touched || sd.date === today())) {
      state.draft = { ...c, base: c.base || 'A', id: sd.id ? c.id : null, createdAt: sd.createdAt || null, touched: !!sd.touched };
      state.editing = !!sd.id && state.logs.some(l => l.id === sd.id);
      if (sd.id && !state.editing) state.draft.id = null;
    } else {
      state.draft = newDraft();
    }

    switchTab('log');

    // Ask the browser not to evict our data under storage pressure (best effort; may be ignored).
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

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

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* optional */ });
    }
  }

  init();
})();
