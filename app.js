import * as L from './logic.js';

// ---------- storage (IndexedDB, one record) ----------
const DB = 'training-tracker', STORE = 'kv';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
let dbp = null;
async function load() {
  dbp = dbp || idb();
  const db = await dbp;
  return new Promise((res, rej) => {
    const q = db.transaction(STORE).objectStore(STORE).get('state');
    q.onsuccess = () => res(q.result || null);
    q.onerror = () => rej(q.error);
  });
}
let saving = Promise.resolve();
function save() {
  const snap = JSON.parse(JSON.stringify(S));
  saving = saving.then(async () => {
    const db = await dbp;
    await new Promise((res, rej) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(snap, 'state');
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
  }).catch((e) => toast('Could not save: ' + e.message));
}

// ---------- state ----------
let S = null;
const ui = { tab: 'today', open: {}, histLimit: 40, showArchived: false, rest: null };

const $ = (sel) => document.querySelector(sel);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const exName = (id) => esc(S.exercises[id]?.name || '?');
const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
const fmtDur = (sec) => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; };
const num = (v) => (v === '' || v == null || isNaN(+v) ? null : +v);

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---------- rendering ----------
function render() {
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  const v = $('#view');
  if (ui.tab === 'today') v.innerHTML = S.active ? viewActive() : viewToday();
  if (ui.tab === 'history') v.innerHTML = viewHistory();
  if (ui.tab === 'progress') v.innerHTML = viewProgress();
  if (ui.tab === 'plan') v.innerHTML = viewPlan();
  if (ui.tab === 'data') v.innerHTML = viewData();
  renderRest();
}

const reasonBadge = (t, ex) => {
  if (!t || t.reason === 'new') return '<span class="badge">first time: enter your weight</span>';
  if (t.reason === 'up') return `<span class="badge up">↑ +${ex.step} kg</span>`;
  if (t.reason === 'down') return '<span class="badge down">↓ reset after 2 misses</span>';
  if (t.reason === 'miss') return '<span class="badge">same weight: hit the range</span>';
  if (t.reason === 'beat') return `<span class="badge">beat ${t.beat}${ex.measure === 'seconds' ? 's' : ' reps'}</span>`;
  if (t.reason === 'baseline') return '<span class="badge">from your Hevy history</span>';
  if (t.fromRamp && t.reason === 'up') return `<span class="badge up">↑ +${ex.step} kg from your last session</span>`;
  if (t.reason === 'ramp') return `<span class="badge">comeback: ${t.pct}% of ${t.base} kg</span>`;
  return '<span class="badge">same weight: more reps</span>';
};
const targetText = (t, sl, ex) => {
  const unit = ex.measure === 'seconds' ? ' s' : '';
  const w = t.w != null && ex.equipment !== 'bodyweight' ? `${t.w} kg × ` : '';
  return `${w}${sl.min}–${sl.max}${unit}`;
};

function rampLine() {
  const ph = L.rampPhase(S);
  return ph ? `<div class="badge up">Comeback · session ${ph.session} of ${ph.total} · ${ph.pct}% weights, ${ph.sets} sets</div>` : '';
}

function backupNudge() {
  if (!S.sessions.length) return '';
  const days = S.lastBackup ? (Date.now() - S.lastBackup) / 864e5 : Infinity;
  if (days < 7) return '';
  return `<div class="nudge" data-act="tab" data-tab="data">${S.lastBackup ? `Last backup ${Math.floor(days)} days ago.` : 'No backup yet.'} Tap to back up your data.</div>`;
}

function viewToday() {
  const i = Math.max(0, S.days.findIndex((d) => d.id === S.nextDayId));
  const day = S.days[i];
  const recent = [...S.sessions].sort((a, b) => b.startedAt - a.startedAt).slice(0, 3);
  const importHint = !Object.keys(S.imported || {}).length && !S.hideImportHint
    ? `<div class="nudge">No Hevy history imported, so targets come only from workouts logged here. <a href="#" data-act="tab" data-tab="data">Import your Hevy CSV</a> for targets based on your full history. <a href="#" data-act="hideimport">Hide</a></div>` : '';
  return `${backupNudge()}${importHint}
  ${day ? `<section class="card">
    <div class="eyebrow">Next up · day ${i + 1} of ${S.days.length}</div>
    ${rampLine()}
    <h1>${esc(day.name)}</h1>
    <ul class="preview">${day.slots.filter((sl) => S.exercises[sl.exId]).map((sl) => {
      const ex = S.exercises[sl.exId]; const b = L.makeBlock(S, sl.exId, day.id, sl.sets, sl.min, sl.max);
      return `<li><span>${esc(ex.name)}</span><span class="muted">${b.sets.length} × ${targetText(b.target, sl, ex)}</span></li>`;
    }).join('')}</ul>
    <button class="primary big" data-act="start" data-day="${day.id}">Start ${esc(day.name)}</button>
    <div class="chips">${S.days.filter((d) => d.id !== day.id).map((d) => `<button class="chip" data-act="start" data-day="${d.id}">${esc(d.name)} instead</button>`).join('')}</div>
  </section>` : '<section class="card"><p>No plan days yet. Add one in Plan.</p></section>'}
  <div class="row2">
    <button class="secondary" data-act="run-form">+ Run</button>
    <button class="secondary" data-act="class-form">+ Class</button>
  </div>
  ${recent.length ? `<h2>Recent</h2>${recent.map(histItem).join('')}` : ''}`;
}

function viewActive() {
  const a = S.active;
  return `<section class="sessionhead">
    <div><div class="eyebrow">${esc(a.dayName)}</div><div id="elapsed" class="elapsed">${fmtDur((Date.now() - a.startedAt) / 1000)}</div></div>
    <button class="primary" data-act="finish">Finish</button>
  </section>
  ${a.blocks.map((b, bi) => blockCard(b, bi)).join('')}
  <button class="secondary wide" data-act="pick" data-for="active">+ Exercise</button>
  <textarea id="notes" placeholder="Session notes (optional)">${esc(a.notes)}</textarea>
  <button class="danger wide" data-act="discard">Discard workout</button>`;
}

function blockCard(b, bi) {
  const ex = S.exercises[b.exId];
  const secs = ex.measure === 'seconds';
  const noW = ex.equipment === 'bodyweight';
  const last = L.lastTimeText(S, b.exId);
  let wn = 0;
  return `<section class="card ex">
    <div class="exhead">
      <div><h3>${esc(ex.name)}</h3><div class="muted small">${b.min}–${b.max}${secs ? ' s' : ' reps'}${last ? ` · last: ${esc(last)}` : ''}</div>${reasonBadge(b.target, ex)}</div>
      <div class="mini"><button data-act="bmove" data-b="${bi}" data-d="-1" aria-label="Move up">↑</button><button data-act="bmove" data-b="${bi}" data-d="1" aria-label="Move down">↓</button><button data-act="bremove" data-b="${bi}" aria-label="Remove">✕</button></div>
    </div>
    ${b.sets.map((x, si) => {
      const label = x.type === 'warmup' ? 'W' : ++wn;
      const cls = x.done ? 'done' : x.skipped ? 'skipped' : '';
      return `<div class="set ${cls} ${x.type}" data-b="${bi}" data-s="${si}">
        <span class="lbl">${label}</span>
        ${noW ? '<span class="field"></span>' : `<span class="field"><button data-act="step" data-k="w" data-d="-1">−</button><input data-k="w" inputmode="decimal" type="number" step="any" value="${x.w ?? ''}" placeholder="kg"><button data-act="step" data-k="w" data-d="1">+</button></span>`}
        <span class="field"><button data-act="step" data-k="r" data-d="-1">−</button><input data-k="r" inputmode="numeric" type="number" value="${x.r ?? ''}" placeholder="${secs ? 's' : 'reps'}"><button data-act="step" data-k="r" data-d="1">+</button></span>
        ${x.done ? '' : `<button class="skip" data-act="skip" aria-label="Skip set">${x.skipped ? '↺' : '✕'}</button>`}
        <button class="tick" data-act="tick" aria-label="Log set">✓</button>
      </div>`;
    }).join('')}
    <div class="row2 small"><button class="link" data-act="addset" data-b="${bi}" data-t="warmup">+ Warm-up</button><button class="link" data-act="addset" data-b="${bi}" data-t="working">+ Set</button></div>
  </section>`;
}

function sessTitle(x) {
  if (x.type === 'run') return `Run · ${x.run.km} km in ${fmtDur(x.run.sec)}${x.run.km ? ` · ${fmtDur(x.run.sec / x.run.km)}/km` : ''}`;
  if (x.type === 'class') return `${esc(x.cls.kind)} class · ${x.cls.min} min · effort ${x.cls.effort}/10`;
  const n = x.sets.filter((s) => s.type === 'working').length;
  return `${esc(x.dayName || 'Workout')} · ${n} sets${x.source === 'hevy' ? ' · Hevy' : ''}`;
}
function histItem(x) {
  const open = ui.open[x.id];
  let body = '';
  if (open && x.type === 'lift') {
    const by = new Map();
    for (const s of x.sets) { if (!by.has(s.order)) by.set(s.order, { exId: s.exId, sets: [] }); by.get(s.order).sets.push(s); }
    body = [...by.values()].map((g) => `<div class="hx"><b>${exName(g.exId)}</b><div class="muted small">${g.sets.filter((s) => !s.skipped).map((s) => `${s.type === 'warmup' ? 'W ' : ''}${s.w != null ? s.w + '×' : ''}${s.r}${S.exercises[s.exId]?.measure === 'seconds' ? 's' : ''}`).join(', ')}</div></div>`).join('');
  }
  if (open) body += `${x.notes ? `<p class="muted small">${esc(x.notes)}</p>` : ''}<button class="link danger" data-act="delsess" data-id="${x.id}">Delete this entry</button>`;
  return `<div class="hist ${open ? 'open' : ''}"><div class="histhead" data-act="toggle" data-id="${x.id}"><span>${sessTitle(x)}</span><span class="muted small">${fmtDate(x.startedAt)}</span></div>${body}</div>`;
}

function viewHistory() {
  const all = [...S.sessions].sort((a, b) => b.startedAt - a.startedAt);
  if (!all.length) return '<section class="card"><p>No workouts yet.</p></section>';
  return `<h2>History</h2>${all.slice(0, ui.histLimit).map(histItem).join('')}
  ${all.length > ui.histLimit ? `<button class="secondary wide" data-act="more">Show more (${all.length - ui.histLimit} left)</button>` : ''}`;
}

// ---------- progress (analytics) ----------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (t) => { const d = new Date(t); return `${d.getDate()} ${MON[d.getMonth()]}`; };

function lineChart(pts, { yKey, fmt = (v) => v, invert = false, h = 170 }) {
  if (pts.length < 2) return '<p class="muted small">Log this exercise twice to see a trend.</p>';
  const W = 340, H = h, pl = 34, pr = 10, pt = 12, pb = 22;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
  const ys = pts.map((p) => p[yKey]);
  let lo = Math.min(...ys), hi = Math.max(...ys); const pad = (hi - lo) * 0.15 || 1; lo -= pad; hi += pad;
  const X = (t) => pl + ((t - t0) / (t1 - t0 || 1)) * (W - pl - pr);
  const Y = (v) => { const f = (v - lo) / (hi - lo); return pt + (invert ? f : 1 - f) * (H - pt - pb); };
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${Y(p[yKey]).toFixed(1)}`).join('');
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
  const best = invert ? Math.min(...ys) : Math.max(...ys);
  const bi = ys.lastIndexOf(best);
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img">
    ${ticks.map((v) => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${pl - 4}" y="${Y(v) + 4}" class="ax" text-anchor="end">${fmt(Math.round(v * 10) / 10)}</text>`).join('')}
    <text x="${pl}" y="${H - 5}" class="ax">${shortDate(t0)}</text><text x="${W - pr}" y="${H - 5}" class="ax" text-anchor="end">${shortDate(t1)}</text>
    <path d="${path}" class="line"/>
    ${pts.map((p) => `<circle cx="${X(p.t)}" cy="${Y(p[yKey])}" r="${p.ramp ? 2.5 : 3}" class="${p.ramp ? 'dot ramp' : 'dot'}"/>`).join('')}
    <circle cx="${X(pts[bi].t)}" cy="${Y(best)}" r="5.5" class="best"/>
  </svg>`;
}

function barChart(weeks) {
  const W = 340, H = 130, pl = 22, pb = 20, pt = 8;
  const max = Math.max(3, ...weeks.map((w) => w.lift + w.class + w.run));
  const bw = (W - pl) / weeks.length;
  const Y = (v) => pt + (1 - v / max) * (H - pt - pb);
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img">
    ${[0, Math.round(max / 2), max].map((v) => `<line x1="${pl}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" class="grid"/><text x="${pl - 4}" y="${Y(v) + 4}" class="ax" text-anchor="end">${v}</text>`).join('')}
    ${weeks.map((w, i) => { const x = pl + i * bw + bw * 0.18, bwi = bw * 0.64; let y0 = 0;
      return ['lift', 'class', 'run'].map((k) => { if (!w[k]) return ''; const r = `<rect x="${x}" y="${Y(y0 + w[k])}" width="${bwi}" height="${Y(y0) - Y(y0 + w[k])}" class="bar ${k}" rx="2"/>`; y0 += w[k]; return r; }).join(''); }).join('')}
    <text x="${pl}" y="${H - 5}" class="ax">${shortDate(weeks[0].week)}</text><text x="${W}" y="${H - 5}" class="ax" text-anchor="end">this week</text>
  </svg>
  <div class="legend small"><span><i class="bar lift"></i>Lifting</span><span><i class="bar class"></i>Classes</span><span><i class="bar run"></i>Runs</span></div>`;
}

function viewProgress() {
  const lifts = S.sessions.filter((x) => x.type === 'lift');
  if (!lifts.length) return '<section class="card"><p>Log a workout or import your Hevy history to see progress.</p></section>';
  const ids = L.chartableExercises(S);
  if (!ui.chartEx || !ids.includes(ui.chartEx)) ui.chartEx = ids[0];
  const span = ui.span ?? 180;
  const c = L.consistency(S);
  const weeks = L.weeklyCounts(S, 12);
  const ms = L.muscleSets(S, 7);
  const msMax = Math.max(10, ...Object.values(ms));
  const keyIds = [...new Set(S.days.flatMap((d) => d.slots.slice(0, 2).map((sl) => sl.exId)))].filter((id) => ids.includes(id));
  const series = ui.chartEx ? L.exerciseSeries(S, ui.chartEx).filter((p) => span === 0 || p.t >= Date.now() - span * 864e5) : [];
  const sum = ui.chartEx ? L.liftSummary(S, ui.chartEx) : null;
  const runs = L.recentRuns(S);
  const ph = L.rampPhase(S);
  return `<h2>Consistency</h2>
  <section class="card">
    <div class="stats"><div><b>${c.daysSinceLift ?? '–'}</b><span>days since lifting</span></div><div><b>${c.perWeek4}</b><span>gym sessions / week (last 4 wks)</span></div><div><b>${weeks[weeks.length - 1].lift}</b><span>lifts this week</span></div></div>
    ${barChart(weeks)}
    ${ph ? `<p class="small muted">Comeback ramp on: weights are ${ph.pct}% on purpose, so ramp sessions are greyed in the charts and left out of PRs and stall checks.</p>` : ''}
  </section>
  <h2>Main lifts</h2>
  <section class="card">
    <table class="lifts"><tr><th>Lift</th><th>Last top set</th><th>4 wk</th><th></th></tr>
    ${keyIds.map((id) => { const s = L.liftSummary(S, id); if (!s) return '';
      const ch = s.change == null ? '–' : `${s.change > 0 ? '+' : ''}${s.change}`;
      const status = s.isBest && s.sessions > 1 ? '<span class="badge up">best ever</span>' : s.stalled ? '<span class="badge down">flat</span>' : s.change > 0 ? '<span class="badge up">up</span>' : '';
      return `<tr data-act="chart" data-id="${id}"><td>${exName(id).replace(/ \(.*\)/, '')}</td><td>${s.last.w}×${s.last.r}</td><td class="${s.change > 0 ? 'up' : s.change < 0 ? 'down' : ''}">${ch}</td><td>${status}</td></tr>`; }).join('')}
    </table>
    <p class="small muted">4 wk = change in estimated 1-rep max vs about 4 weeks earlier (kg). Flat = no gain over those 4 weeks. Tap a lift to chart it.</p>
  </section>
  <h2>Strength trend</h2>
  <section class="card">
    <select id="chartex">${ids.map((id) => `<option value="${id}" ${id === ui.chartEx ? 'selected' : ''}>${exName(id)}</option>`).join('')}</select>
    <div class="chips">${[[90, '3 mo'], [180, '6 mo'], [365, '1 yr'], [0, 'All']].map(([d, l]) => `<button class="chip ${d === span ? 'on' : ''}" data-act="span" data-d="${d}">${l}</button>`).join('')}</div>
    ${lineChart(series, { yKey: 'e1', fmt: (v) => v })}
    ${sum ? `<p class="small">Estimated 1RM now <b>${sum.last.e1} kg</b> (${sum.last.w}×${sum.last.r}). Best <b>${sum.best.e1} kg</b> on ${fmtDate(sum.best.t)} (${sum.best.w}×${sum.best.r}).</p>` : ''}
  </section>
  <h2>Sets per muscle · last 7 days</h2>
  <section class="card">
    ${L.MUSCLE_GROUPS.map((g) => `<div class="mrow"><span>${g}</span><span class="mbar"><i style="width:${(ms[g] / msMax) * 100}%" class="${ms[g] < 6 ? 'low' : ''}"></i></span><b>${ms[g]}</b></div>`).join('')}
    <p class="small muted">Working sets only. Around 10 or more hard sets a week per muscle is a common target for growth; under 6 is flagged.</p>
  </section>
  ${runs.length >= 2 ? `<h2>Run pace</h2><section class="card">${lineChart(runs, { yKey: 'pace', fmt: (v) => fmtDur(v * 60), invert: true, h: 140 })}<p class="small muted">Minutes per km, lower is faster. Last: ${runs[runs.length - 1].km} km at ${fmtDur(runs[runs.length - 1].pace * 60)}/km.</p></section>` : ''}`;
}

function viewPlan() {
  const exs = Object.values(S.exercises).filter((x) => ui.showArchived || !x.archived).sort((a, b) => a.name.localeCompare(b.name));
  const ph = L.rampPhase(S);
  return `<h2>Ease back in</h2>
  <section class="card small">${ph
    ? `<p><b>Comeback ramp on:</b> session ${ph.session} of ${ph.total}. Now ${ph.pct}% of your pre-break weights, ${ph.sets} sets each. Then ${S.ramp.phases.slice(ph.index + 1).map((p) => p.pct + '%').join(', ') || 'normal'}, then back to normal progression from your old numbers.</p><button class="danger wide" data-act="rampoff">End ramp now</button>`
    : `<p class="muted">After a break or illness: 3 sessions at 60% (2 sets), 3 at 75%, 3 at 90%, then normal progression from your pre-break numbers. It counts gym sessions, not days, so trips don't skip a step.</p><button class="secondary wide" data-act="rampon">Start a comeback ramp</button>`}</section>
  <h2>Rotation</h2>
  <p class="muted small">The app runs these days in order. Finishing a workout moves to the next one.</p>
  ${S.days.map((d, i) => `<section class="card day">
    <div class="exhead"><div><h3>${i + 1}. ${esc(d.name)} ${d.id === S.nextDayId ? '<span class="badge up">next</span>' : ''}</h3><div class="muted small">${d.slots.map((s) => exName(s.exId)).join(' · ')}</div></div>
    <div class="mini"><button data-act="dmove" data-i="${i}" data-d="-1">↑</button><button data-act="dmove" data-i="${i}" data-d="1">↓</button></div></div>
    <div class="row2 small"><button class="link" data-act="dayedit" data-id="${d.id}">Edit</button>${d.id !== S.nextDayId ? `<button class="link" data-act="setnext" data-id="${d.id}">Make next</button>` : ''}</div>
  </section>`).join('')}
  <button class="secondary wide" data-act="dayadd">+ Add day</button>
  <h2>Exercises</h2>
  <div class="row2"><button class="secondary" data-act="exnew">+ New exercise</button><button class="secondary" data-act="togglearch">${ui.showArchived ? 'Hide' : 'Show'} archived</button></div>
  <div class="list">${exs.map((x) => `<div class="li" data-act="exedit" data-id="${x.id}"><span>${esc(x.name)}${x.archived ? ' <span class="muted small">(archived)</span>' : ''}</span><span class="muted small">${L.EQUIPMENT[x.equipment]?.label.split(' ')[0] || x.equipment}</span></div>`).join('')}</div>`;
}

function viewData() {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const lifts = S.sessions.filter((x) => x.type === 'lift').length;
  return `<h2>Export</h2>
  <section class="card">
    <p class="small muted">One CSV with every set, run and class. Leave the dates empty to export everything.</p>
    <div class="row2"><label>From<input type="date" id="from"></label><label>To<input type="date" id="to"></label></div>
    <button class="primary wide" data-act="csv">Export CSV</button>
  </section>
  <h2>Backup</h2>
  <section class="card">
    <p class="small">Last backup: <b>${S.lastBackup ? fmtDate(S.lastBackup) : 'never'}</b></p>
    <p class="small muted">Your data lives only on this phone. Save a backup to Files every week so a cleared phone or a deleted app can't lose it.</p>
    <button class="primary wide" data-act="backup">Back up now</button>
    <label class="secondary wide filebtn">Restore from backup<input type="file" accept=".json,application/json" data-act="restore" hidden></label>
  </section>
  <h2>Import from Hevy</h2>
  <section class="card">
    <p class="small muted">In Hevy: Profile → Settings → Export & Import Data → Export workouts. Then pick that CSV here. Sessions already imported are skipped, so importing twice is safe. Lighter sets at the start of an exercise are marked as warm-ups.</p>
    <label class="secondary wide filebtn">Choose Hevy CSV<input type="file" accept=".csv,text/csv" data-act="hevy" hidden></label>
  </section>
  <h2>About</h2>
  <section class="card small">
    <p>${lifts} lifting sessions, ${S.sessions.filter((x) => x.type === 'run').length} runs, ${S.sessions.filter((x) => x.type === 'class').length} classes stored.</p>
    <p class="muted">${ui.persisted == null ? '' : ui.persisted ? 'Storage is marked persistent.' : 'Storage is not marked persistent, so keep regular backups.'}</p>
    ${standalone ? '' : '<p><b>Install:</b> in Safari tap the Share button, then "Add to Home Screen". Use the app from that icon; data in Safari and in the installed app are kept separately.</p>'}
    <button class="danger wide" data-act="wipe">Erase all data</button>
  </section>`;
}

// ---------- sheets (modal forms) ----------
function sheet(html) {
  $('#sheet').innerHTML = `<div class="sheetbody">${html}</div>`;
  $('#sheet').classList.add('show');
  $('#sheet').querySelector('input:not([type=hidden]),select')?.focus?.();
}
function closeSheet() { $('#sheet').classList.remove('show'); $('#sheet').innerHTML = ''; }

function runForm(parentId = null) {
  sheet(`<h2>Add a run</h2>
    <label>Distance (km)<input id="km" type="number" inputmode="decimal" step="any"></label>
    <div class="row2"><label>Minutes<input id="mm" type="number" inputmode="numeric"></label><label>Seconds<input id="ss" type="number" inputmode="numeric"></label></div>
    <label>Date<input id="dt" type="date" value="${L.ymd(Date.now())}"></label>
    <label>Notes<input id="nt" type="text"></label>
    <div class="row2"><button class="secondary" data-act="close">Cancel</button><button class="primary" data-act="saverun" data-parent="${parentId || ''}">Save run</button></div>`);
}
function classForm() {
  sheet(`<h2>Add a class</h2>
    <label>Class<select id="ck">${S.classTypes.map((c) => `<option>${esc(c)}</option>`).join('')}<option value="__new">Other…</option></select></label>
    <label id="cknew" hidden>Class name<input id="cknewv" type="text"></label>
    <label>Minutes<input id="cm" type="number" inputmode="numeric" value="60"></label>
    <label>How hard it felt: <b id="cev">7</b>/10<input id="ce" type="range" min="1" max="10" value="7"></label>
    <label>Date<input id="dt" type="date" value="${L.ymd(Date.now())}"></label>
    <div class="row2"><button class="secondary" data-act="close">Cancel</button><button class="primary" data-act="saveclass">Save class</button></div>`);
}
function dateToTs(v) { const [y, m, d] = v.split('-').map(Number); const n = new Date(); return new Date(y, m - 1, d, n.getHours(), n.getMinutes()).getTime(); }

function exForm(id, prefill = '', then = null) {
  const x = id ? S.exercises[id] : { name: prefill, equipment: 'machine', step: 5, measure: 'reps', rest: 120, archived: false };
  sheet(`<h2>${id ? 'Edit' : 'New'} exercise</h2>
    <label>Name<input id="xn" type="text" value="${esc(x.name)}"></label>
    <label>Equipment<select id="xe">${Object.entries(L.EQUIPMENT).map(([k, v]) => `<option value="${k}" ${k === x.equipment ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
    <div class="row2"><label>Weight step (kg)<input id="xs" type="number" inputmode="decimal" step="any" value="${x.step}"></label><label>Rest (s)<input id="xr" type="number" inputmode="numeric" value="${x.rest}"></label></div>
    <label>Counted in<select id="xm"><option value="reps" ${x.measure === 'reps' ? 'selected' : ''}>Reps</option><option value="seconds" ${x.measure === 'seconds' ? 'selected' : ''}>Seconds</option></select></label>
    ${id ? `<label class="check"><input id="xa" type="checkbox" ${x.archived ? 'checked' : ''}> Archived (hidden from lists, history kept)</label>` : ''}
    <div class="row2"><button class="secondary" data-act="close">Cancel</button><button class="primary" data-act="saveex" data-id="${id || ''}" data-then="${then || ''}">Save</button></div>`);
}

function pickList(q) {
  const k = q.trim().toLowerCase();
  const list = Object.values(S.exercises).filter((x) => !k || x.name.toLowerCase().includes(k)).sort((a, b) => (a.archived - b.archived) || a.name.localeCompare(b.name)).slice(0, 60);
  const exact = k && list.some((x) => x.name.toLowerCase() === k);
  return `${k && !exact ? `<div class="li create" data-act="pickcreate">+ Create "${esc(q.trim())}"</div>` : ''}
    ${list.map((x) => `<div class="li" data-act="pickone" data-id="${x.id}"><span>${esc(x.name)}</span>${x.archived ? '<span class="muted small">history</span>' : ''}</div>`).join('')}`;
}
function picker(forWhat) {
  ui.pick = { forWhat, q: '' };
  sheet(`<h2>Add exercise</h2>
    <input id="pq" type="search" placeholder="Search or type a new name" autocomplete="off">
    <div class="list pick" id="plist">${pickList('')}</div>
    <button class="secondary wide" data-act="close">Cancel</button>`);
}

function picked(exId) {
  const { forWhat } = ui.pick;
  if (S.exercises[exId].archived) S.exercises[exId].archived = false;
  if (forWhat === 'active') {
    const day = S.days.find((d) => d.id === S.active.dayId);
    sheet(`<h2>${exName(exId)}</h2>
      <p class="muted small">Add it to this workout only, or to the ${esc(S.active.dayName)} plan from now on?</p>
      <label>Sets<input id="ps" type="number" inputmode="numeric" value="3"></label>
      <div class="row2"><label>Min reps<input id="pmin" type="number" inputmode="numeric" value="8"></label><label>Max reps<input id="pmax" type="number" inputmode="numeric" value="12"></label></div>
      <div class="row2"><button class="secondary" data-act="addactive" data-id="${exId}" data-plan="0">Just today</button>${day ? `<button class="primary" data-act="addactive" data-id="${exId}" data-plan="1">Add to plan</button>` : ''}</div>`);
  } else {
    const day = S.days.find((d) => d.id === forWhat);
    day.slots.push({ exId, sets: 3, min: 8, max: 12 });
    save(); dayEditor(day.id);
  }
}

function dayEditor(id) {
  const d = S.days.find((x) => x.id === id);
  sheet(`<h2>Edit day</h2>
    <label>Name<input id="dn" type="text" value="${esc(d.name)}" data-day="${d.id}"></label>
    <div class="slots">${d.slots.map((s, i) => `<div class="slot" data-i="${i}">
      <div class="exhead"><b>${exName(s.exId)}</b><div class="mini"><button data-act="smove" data-day="${d.id}" data-i="${i}" data-d="-1">↑</button><button data-act="smove" data-day="${d.id}" data-i="${i}" data-d="1">↓</button><button data-act="sdel" data-day="${d.id}" data-i="${i}">✕</button></div></div>
      <div class="row3"><label>Sets<input data-slot="sets" data-day="${d.id}" data-i="${i}" type="number" inputmode="numeric" value="${s.sets}"></label><label>Min<input data-slot="min" data-day="${d.id}" data-i="${i}" type="number" inputmode="numeric" value="${s.min}"></label><label>Max<input data-slot="max" data-day="${d.id}" data-i="${i}" type="number" inputmode="numeric" value="${s.max}"></label></div>
    </div>`).join('')}</div>
    <button class="secondary wide" data-act="pick" data-for="${d.id}">+ Add exercise</button>
    <div class="row2"><button class="danger" data-act="daydel" data-id="${d.id}">Delete day</button><button class="primary" data-act="closeplan">Done</button></div>`);
}

// ---------- rest timer ----------
function startRest(sec) { ui.rest = { end: Date.now() + sec * 1000, total: sec }; renderRest(); }
function renderRest() {
  const el = $('#rest');
  if (!ui.rest || !S.active) { el.classList.remove('show'); return; }
  const left = (ui.rest.end - Date.now()) / 1000;
  el.classList.add('show');
  el.classList.toggle('over', left <= 0);
  el.innerHTML = `<span>Rest ${left > 0 ? fmtDur(left) : 'done: next set'}</span><span><button data-act="rest30">+30s</button><button data-act="restoff">✕</button></span><i style="width:${Math.max(0, Math.min(100, (left / ui.rest.total) * 100))}%"></i>`;
}
setInterval(() => {
  if (S?.active) { const e = $('#elapsed'); if (e) e.textContent = fmtDur((Date.now() - S.active.startedAt) / 1000); }
  if (ui.rest) renderRest();
}, 1000);

// ---------- files ----------
function shareOrDownload(name, text, type) {
  const blob = new Blob([text], { type });
  const file = new File([blob], name, { type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    return navigator.share({ files: [file], title: name }).then(() => true, (e) => { if (e.name !== 'AbortError') toast('Share failed: ' + e.message); return false; });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return Promise.resolve(true);
}
const readFile = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsText(f); });

// ---------- actions ----------
function setAt(el) { const row = el.closest('.set'); return row ? { b: +row.dataset.b, s: +row.dataset.s } : null; }

const actions = {
  tab: (el) => { ui.tab = el.dataset.tab; render(); scrollTo(0, 0); },
  start: (el) => { S.active = L.startSession(S, el.dataset.day); save(); render(); scrollTo(0, 0); },
  tick: (el) => {
    const p = setAt(el); const b = S.active.blocks[p.b]; const x = b.sets[p.s];
    x.done = !x.done; x.skipped = false; x.at = x.done ? Date.now() : null;
    save(); render();
    if (x.done) startRest(S.exercises[b.exId].rest || 120);
  },
  skip: (el) => { const p = setAt(el); const x = S.active.blocks[p.b].sets[p.s]; x.skipped = !x.skipped; save(); render(); },
  step: (el) => {
    const p = setAt(el); const b = S.active.blocks[p.b]; const x = b.sets[p.s]; const ex = S.exercises[b.exId];
    const k = el.dataset.k, d = +el.dataset.d;
    if (k === 'w') { const st = ex.step || 1; setWeight(b, p.s, Math.max(0, Math.round(((x.w || 0) + d * st) * 100) / 100)); }
    else x.r = Math.max(0, (x.r || 0) + d * (ex.measure === 'seconds' ? 5 : 1));
    save(); render();
  },
  addset: (el) => {
    const b = S.active.blocks[+el.dataset.b]; const t = el.dataset.t;
    if (t === 'warmup') {
      const firstW = b.sets.find((x) => x.type === 'working')?.w;
      const i = b.sets.filter((x) => x.type === 'warmup').length;
      b.sets.splice(i, 0, { type: 'warmup', w: firstW ? Math.round(firstW * 0.5 / 2.5) * 2.5 : null, r: 10, done: false, skipped: false, at: null });
    } else {
      const last = [...b.sets].reverse().find((x) => x.type === 'working');
      b.sets.push({ type: 'working', tw: last?.tw ?? null, w: last?.w ?? null, r: last?.r ?? b.max, done: false, skipped: false, at: null });
    }
    save(); render();
  },
  bmove: (el) => { const i = +el.dataset.b, j = i + +el.dataset.d; const bl = S.active.blocks; if (j < 0 || j >= bl.length) return; [bl[i], bl[j]] = [bl[j], bl[i]]; save(); render(); },
  bremove: (el) => { const i = +el.dataset.b; if (S.active.blocks[i].sets.some((x) => x.done) && !confirm('Remove this exercise and its logged sets from this workout?')) return; S.active.blocks.splice(i, 1); save(); render(); },
  finish: () => {
    if (!S.active.blocks.some((b) => b.sets.some((x) => x.done))) {
      if (!confirm('No sets are logged, so there is nothing to save. Close this workout?')) return;
      L.finishSession(S, S.active); ui.rest = null; save(); render(); scrollTo(0, 0); return;
    }
    const left = S.active.blocks.flatMap((b) => b.sets).filter((x) => !x.done && !x.skipped).length;
    if (left && !confirm(`${left} set${left > 1 ? 's are' : ' is'} not logged and will be dropped. Finish anyway?`)) return;
    S.active.notes = $('#notes')?.value || S.active.notes;
    const sess = L.finishSession(S, S.active); ui.rest = null; save(); render(); scrollTo(0, 0);
    sheet(`<h2>Saved ✓</h2><p>${esc(sess.dayName)} logged. Next up: <b>${esc(S.days.find((d) => d.id === S.nextDayId)?.name || '')}</b>.</p>
      <div class="row2"><button class="secondary" data-act="close">Done</button><button class="primary" data-act="run-form" data-parent="${sess.id}">Add a run</button></div>`);
  },
  discard: () => { if (!confirm('Discard this workout? Nothing from it will be saved.')) return; S.active = null; ui.rest = null; save(); render(); },
  'run-form': (el) => runForm(el.dataset.parent || null),
  'class-form': () => classForm(),
  saverun: (el) => {
    const km = num($('#km').value), sec = (num($('#mm').value) || 0) * 60 + (num($('#ss').value) || 0);
    if (!km || !sec) return toast('Enter distance and time');
    const parent = S.sessions.find((x) => x.id === el.dataset.parent);
    S.sessions.push({ id: L.uid('s'), type: 'run', parentId: parent?.id || null, startedAt: parent && $('#dt').value === L.ymd(parent.startedAt) ? parent.endedAt + 1 : dateToTs($('#dt').value), endedAt: null, notes: $('#nt').value, source: 'app', run: { km, sec } });
    save(); closeSheet(); render(); toast(`Run saved · ${fmtDur(sec / km)}/km`);
  },
  saveclass: () => {
    let kind = $('#ck').value;
    if (kind === '__new') { kind = $('#cknewv').value.trim(); if (!kind) return toast('Name the class'); if (!S.classTypes.includes(kind)) S.classTypes.push(kind); }
    S.sessions.push({ id: L.uid('s'), type: 'class', startedAt: dateToTs($('#dt').value), endedAt: null, notes: '', source: 'app', cls: { kind, min: num($('#cm').value) || 0, effort: +$('#ce').value } });
    save(); closeSheet(); render(); toast('Class saved');
  },
  close: () => closeSheet(),
  closeplan: () => { closeSheet(); render(); },
  toggle: (el) => { ui.open[el.dataset.id] = !ui.open[el.dataset.id]; render(); },
  more: () => { ui.histLimit += 40; render(); },
  delsess: (el) => { if (!confirm('Delete this entry for good?')) return; S.sessions = S.sessions.filter((x) => x.id !== el.dataset.id); save(); render(); },
  dmove: (el) => { const i = +el.dataset.i, j = i + +el.dataset.d; if (j < 0 || j >= S.days.length) return; [S.days[i], S.days[j]] = [S.days[j], S.days[i]]; save(); render(); },
  setnext: (el) => { S.nextDayId = el.dataset.id; save(); render(); },
  dayadd: () => { const d = { id: L.uid('d'), name: 'New day', slots: [] }; S.days.push(d); if (!S.nextDayId) S.nextDayId = d.id; save(); render(); dayEditor(d.id); },
  dayedit: (el) => dayEditor(el.dataset.id),
  daydel: (el) => {
    if (!confirm('Delete this day from the rotation? Past workouts stay in History.')) return;
    S.days = S.days.filter((d) => d.id !== el.dataset.id);
    if (S.nextDayId === el.dataset.id) S.nextDayId = S.days[0]?.id || null;
    save(); closeSheet(); render();
  },
  smove: (el) => { const d = S.days.find((x) => x.id === el.dataset.day); const i = +el.dataset.i, j = i + +el.dataset.d; if (j < 0 || j >= d.slots.length) return; [d.slots[i], d.slots[j]] = [d.slots[j], d.slots[i]]; save(); dayEditor(d.id); },
  sdel: (el) => { const d = S.days.find((x) => x.id === el.dataset.day); d.slots.splice(+el.dataset.i, 1); save(); dayEditor(d.id); },
  pick: (el) => picker(el.dataset.for),
  pickone: (el) => picked(el.dataset.id),
  pickcreate: () => exForm(null, ui.pick.q.trim(), 'pick'),
  addactive: (el) => {
    const exId = el.dataset.id; const sets = num($('#ps').value) || 3, min = num($('#pmin').value) || 8, max = Math.max(min, num($('#pmax').value) || 12);
    S.active.blocks.push(L.makeBlock(S, exId, S.active.dayId, sets, min, max));
    if (el.dataset.plan === '1') S.days.find((d) => d.id === S.active.dayId)?.slots.push({ exId, sets, min, max });
    save(); closeSheet(); render();
  },
  exnew: () => exForm(null),
  exedit: (el) => exForm(el.dataset.id),
  saveex: (el) => {
    const name = $('#xn').value.trim(); if (!name) return toast('Name it');
    const clash = L.findExercise(S, name);
    const id = el.dataset.id;
    if (clash && clash.id !== id) return toast('An exercise with that name already exists');
    const x = id ? S.exercises[id] : L.newExercise(name);
    Object.assign(x, { name, equipment: $('#xe').value, step: num($('#xs').value) ?? 0, rest: num($('#xr').value) || 120, measure: $('#xm').value });
    if (id) x.archived = $('#xa').checked;
    S.exercises[x.id] = x; save();
    if (el.dataset.then === 'pick') return picked(x.id);
    closeSheet(); render();
  },
  hideimport: () => { S.hideImportHint = true; save(); render(); },
  rampon: () => { L.startRamp(S); save(); render(); toast('Comeback ramp started'); },
  rampoff: () => { if (!confirm('End the comeback ramp and go back to full weights?')) return; S.ramp = null; save(); render(); },
  chart: (el) => { ui.chartEx = el.dataset.id; render(); document.querySelector('#chartex')?.scrollIntoView({ block: 'center' }); },
  span: (el) => { ui.span = +el.dataset.d; render(); },
  togglearch: () => { ui.showArchived = !ui.showArchived; render(); },
  csv: () => {
    const from = $('#from').value || null, to = $('#to').value || null;
    shareOrDownload(`training-${L.ymd(Date.now())}.csv`, L.toCSV(S, from, to), 'text/csv');
  },
  backup: () => {
    shareOrDownload(`training-backup-${L.ymd(Date.now())}.json`, L.backupJSON(S), 'application/json').then((ok) => { if (ok) { S.lastBackup = Date.now(); save(); render(); toast('Backup saved'); } });
  },
  rest30: () => { if (ui.rest) { ui.rest.end += 30000; ui.rest.total += 30; renderRest(); } },
  restoff: () => { ui.rest = null; renderRest(); },
  wipe: () => {
    if (!confirm('Erase ALL workouts, plan and settings on this phone? Back up first if unsure.')) return;
    if (!confirm('Really erase everything? This cannot be undone.')) return;
    S = L.defaultState(); save(); render(); toast('Erased');
  },
};

function setWeight(b, si, w) {
  const x = b.sets[si]; x.w = w;
  // carry a changed working weight to the later sets that aren't logged yet
  if (x.type === 'working') b.sets.forEach((y, i) => { if (i > si && y.type === 'working' && !y.done) y.w = w; });
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'INPUT') return;
  if (el.tagName === 'A') e.preventDefault();
  actions[el.dataset.act]?.(el, e);
});
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.matches('.set input')) {
    const p = setAt(el); const b = S.active.blocks[p.b]; const v = num(el.value);
    if (el.dataset.k === 'w') setWeight(b, p.s, v); else b.sets[p.s].r = v;
    save(); render();
  } else if (el.id === 'notes') { S.active.notes = el.value; save(); }
  else if (el.id === 'dn') { S.days.find((d) => d.id === el.dataset.day).name = el.value.trim() || 'Day'; save(); }
  else if (el.dataset.slot) {
    const d = S.days.find((x) => x.id === el.dataset.day); const s = d.slots[+el.dataset.i];
    s[el.dataset.slot] = Math.max(el.dataset.slot === 'sets' ? 1 : 0, num(el.value) || 0);
    if (s.max < s.min) s.max = s.min;
    save();
  } else if (el.id === 'chartex') { ui.chartEx = el.value; render(); }
  else if (el.id === 'ck') { $('#cknew').hidden = el.value !== '__new'; }
  else if (el.dataset.act === 'restore' && el.files[0]) {
    try {
      const st = L.restoreJSON(await readFile(el.files[0]));
      if (!confirm(`Replace everything on this phone with this backup (${st.sessions.length} entries)?`)) return;
      S = st; save(); render(); toast('Restored');
    } catch (err) { toast(err.message); }
    el.value = '';
  } else if (el.dataset.act === 'hevy' && el.files[0]) {
    try {
      const rows = L.parseCSV(await readFile(el.files[0]));
      if (!rows.length || !('exercise_title' in rows[0])) throw new Error("That doesn't look like a Hevy workout export.");
      const r = L.importHevy(S, rows); save(); render();
      toast(`Imported ${r.sessions} workouts, ${r.runs} runs${r.skipped ? ` (${r.skipped} already here)` : ''}`);
    } catch (err) { toast(err.message); }
    el.value = '';
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'pq') { ui.pick.q = e.target.value; $('#plist').innerHTML = pickList(e.target.value); }
  if (e.target.id === 'ce') $('#cev').textContent = e.target.value;
});
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; render(); scrollTo(0, 0); }));

// ---------- boot ----------
(async () => {
  try { S = await load(); } catch (e) { toast('Storage error: ' + e.message); }
  if (!S) { S = L.defaultState(); save(); }
  render();
  if (navigator.storage?.persist) {
    const ok = await navigator.storage.persisted() || await navigator.storage.persist();
    ui.persisted = ok; if (ui.tab === 'data') render();
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
})();
