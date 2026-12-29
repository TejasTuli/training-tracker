// Pure logic: no DOM. Shared by the app and the tests.

export const VERSION = 1;

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

export const EQUIPMENT = {
  barbell: { label: 'Barbell', step: 2.5 },
  dumbbell: { label: 'Dumbbell', step: 2 },
  machine: { label: 'Machine', step: 5 },
  cable: { label: 'Cable', step: 5 },
  // Assisted machines: log the net load you move (bodyweight minus assistance), so higher = harder like any lift.
  assisted: { label: 'Assisted (log bodyweight − assistance)', step: 5 },
  bodyweight: { label: 'Bodyweight', step: 0 },
};

// ---------- default plan (approved 2026-12-20) ----------
const DEFAULT_EXERCISES = [
  ['Bench Press (Barbell)', 'barbell'],
  ['Incline Bench Press (Dumbbell)', 'dumbbell'],
  ['Shoulder Press (Dumbbell)', 'dumbbell'],
  ['Lateral Raise (Dumbbell)', 'dumbbell'],
  ['Skullcrusher (Barbell)', 'barbell'],
  ['Lat Pulldown (Cable)', 'cable'],
  ['Bent Over Row (Barbell)', 'barbell'],
  ['Face Pull', 'cable'],
  ['Hammer Curl (Dumbbell)', 'dumbbell'],
  ['Crunch (Machine)', 'machine'],
  ['Hack Squat (Machine)', 'machine'],
  ['Romanian Deadlift (Barbell)', 'barbell'],
  ['Leg Press (Machine)', 'machine'],
  ['Seated Leg Curl (Machine)', 'machine'],
  ['Standing Calf Raise (Machine)', 'machine'],
  ['Overhead Press (Barbell)', 'barbell'],
  ['Bench Press (Dumbbell)', 'dumbbell'],
  ['Pull Up (Assisted)', 'assisted'],
  ['Dumbbell Row', 'dumbbell'],
  ['Deadlift (Barbell)', 'barbell'],
  ['Bulgarian Split Squat (Dumbbell)', 'dumbbell'],
  ['Leg Extension (Machine)', 'machine'],
  ['Hip Adduction (Machine)', 'machine'],
  ['Hip Abduction (Machine)', 'machine'],
  ['Plank', 'bodyweight', 'seconds'],
];

const DEFAULT_DAYS = [
  ['Push', [['Bench Press (Barbell)', 3, 6, 10], ['Incline Bench Press (Dumbbell)', 3, 8, 12], ['Shoulder Press (Dumbbell)', 3, 8, 12], ['Lateral Raise (Dumbbell)', 3, 12, 15], ['Skullcrusher (Barbell)', 3, 8, 12]]],
  ['Pull', [['Lat Pulldown (Cable)', 3, 8, 12], ['Bent Over Row (Barbell)', 3, 6, 10], ['Face Pull', 3, 12, 15], ['Hammer Curl (Dumbbell)', 3, 10, 12], ['Crunch (Machine)', 3, 10, 15]]],
  ['Legs', [['Hack Squat (Machine)', 3, 6, 10], ['Romanian Deadlift (Barbell)', 3, 8, 10], ['Leg Press (Machine)', 3, 10, 15], ['Seated Leg Curl (Machine)', 3, 10, 12], ['Standing Calf Raise (Machine)', 3, 12, 15]]],
  ['Upper', [['Overhead Press (Barbell)', 3, 6, 10], ['Bench Press (Dumbbell)', 3, 8, 12], ['Pull Up (Assisted)', 3, 6, 10], ['Dumbbell Row', 3, 8, 12], ['Lateral Raise (Dumbbell)', 3, 12, 15]]],
  ['Lower', [['Deadlift (Barbell)', 3, 5, 8], ['Bulgarian Split Squat (Dumbbell)', 3, 8, 12], ['Leg Extension (Machine)', 3, 12, 15], ['Hip Adduction (Machine)', 2, 12, 15], ['Hip Abduction (Machine)', 2, 12, 15], ['Plank', 3, 30, 60]]],
];

export function newExercise(name, equipment = 'machine', measure = 'reps') {
  return { id: uid('x'), name: name.trim(), equipment, step: EQUIPMENT[equipment]?.step ?? 5, measure, rest: 120, archived: false };
}

export function defaultState() {
  const s = { version: VERSION, exercises: {}, days: [], nextDayId: null, sessions: [], active: null, ramp: null, classTypes: ['Yoga', 'Boxing'], lastBackup: null, imported: {} };
  for (const [name, eq, measure] of DEFAULT_EXERCISES) {
    const x = newExercise(name, eq, measure || 'reps');
    s.exercises[x.id] = x;
  }
  for (const [name, slots] of DEFAULT_DAYS) {
    s.days.push({ id: uid('d'), name, slots: slots.map(([n, sets, min, max]) => ({ exId: findExercise(s, n).id, sets, min, max })) });
  }
  s.nextDayId = s.days[0].id;
  return s;
}

export function findExercise(s, name) {
  const k = name.trim().toLowerCase();
  return Object.values(s.exercises).find((x) => x.name.toLowerCase() === k) || null;
}

// ---------- progression ----------
const working = (sess, exId) => sess.sets.filter((x) => x.exId === exId && x.type === 'working' && !x.skipped && x.r != null);

// Lift sessions (finished) that include working sets of exId, newest first.
export function history(s, exId, includeRamp = false) {
  return s.sessions
    .filter((x) => x.type === 'lift' && (includeRamp || !x.ramp) && working(x, exId).length)
    .sort((a, b) => b.startedAt - a.startedAt);
}

const fix = (n) => Math.round(n * 100) / 100;

// Judge the heaviest working weight of the session, using only the sets done at that weight.
function judge(sess, exId, min, max) {
  const ws = working(sess, exId);
  const w = Math.max(...ws.map((x) => x.w ?? 0));
  const at = ws.filter((x) => (x.w ?? 0) === w);
  return { w, allTop: at.every((x) => x.r >= max), miss: at.some((x) => x.r < min), ws };
}

// Returns { w, note, reason } for the next session of exId on dayId with range min-max.
export function target(s, exId, dayId, min, max) {
  const ex = s.exercises[exId];
  let all = history(s, exId), fromRamp = false;
  // No full-weight history (e.g. Hevy not imported): use comeback sessions as they were lifted.
  if (!all.length) { all = history(s, exId, true); fromRamp = all.length > 0; }
  const t = targetFrom(s, ex, exId, dayId, min, max, all);
  return fromRamp ? { ...t, fromRamp } : t;
}

function targetFrom(s, ex, exId, dayId, min, max, all) {
  const sameDay = all.filter((x) => x.dayId && x.dayId === dayId);
  const pool = sameDay.length ? sameDay : all;
  if (!pool.length) return { w: null, reason: 'new' };
  const last = judge(pool[0], exId, min, max);
  if (ex.measure === 'seconds' || ex.equipment === 'bodyweight') {
    const best = Math.max(...last.ws.map((x) => x.r));
    return { w: last.w || null, beat: best, reason: 'beat' };
  }
  const step = ex.step || 0;
  if (last.allTop) return { w: fix(last.w + step), reason: 'up' };
  // Imported history was logged without these rep ranges, so a "miss" there isn't a real miss:
  // start from the weight he managed the most reps with (heaviest on ties).
  const imported = working(pool[0], exId)[0].tmin == null;
  if (imported && last.miss) {
    const best = [...last.ws].sort((a, b) => b.r - a.r || (b.w ?? 0) - (a.w ?? 0))[0];
    return { w: best.w, reason: 'baseline' };
  }
  if (last.miss && pool[1]) {
    const prev = judge(pool[1], exId, min, max);
    const prevImported = working(pool[1], exId)[0].tmin == null;
    if (!prevImported && prev.miss && prev.w === last.w) {
      // about 10% lighter, to the nearest step, and always at least one step
      let w = step ? Math.round((last.w * 0.9) / step) * step : last.w * 0.9;
      if (w >= last.w) w = last.w - step;
      return { w: fix(w), reason: 'down' };
    }
  }
  return { w: last.w, reason: last.miss ? 'miss' : 'same' };
}

export function lastTimeText(s, exId) {
  const h = history(s, exId, true)[0];
  if (!h) return '';
  const unit = s.exercises[exId].measure === 'seconds' ? 's' : '';
  return working(h, exId).map((x) => (x.w ? `${x.w}×${x.r}${unit}` : `${x.r}${unit}`)).join(', ');
}

// ---------- comeback ramp (after a break) ----------
// Counts gym sessions, not dates, so a trip in the middle doesn't skip a phase.
export const DEFAULT_RAMP = [{ n: 3, pct: 60, sets: 2 }, { n: 3, pct: 75, sets: 3 }, { n: 3, pct: 90, sets: 3 }];
export function rampPhase(s) {
  if (!s.ramp) return null;
  const done = s.sessions.filter((x) => x.type === 'lift' && x.ramp && x.startedAt >= s.ramp.startedAt).length;
  let k = 0;
  for (const [i, ph] of s.ramp.phases.entries()) { k += ph.n; if (done < k) return { ...ph, index: i, session: done + 1, total: s.ramp.phases.reduce((a, b) => a + b.n, 0) }; }
  return null;
}
export function startRamp(s, phases = DEFAULT_RAMP) { s.ramp = { startedAt: Date.now(), phases }; }
function scale(ex, w, pct) {
  if (w == null) return null;
  const step = ex.step || 0;
  const raw = w * pct / 100;
  return step ? Math.max(0, Math.round(raw / step) * step) : Math.round(raw * 10) / 10;
}

// Build the blocks for a new active lift session from a plan day.
export function makeBlock(s, exId, dayId, sets, min, max) {
  let t = target(s, exId, dayId, min, max);
  const ex = s.exercises[exId];
  const ph = rampPhase(s);
  if (ph && !t.fromRamp) {
    t = { ...t, w: scale(ex, t.w, ph.pct), base: t.w, reason: t.w == null ? t.reason : 'ramp', pct: ph.pct };
    // If he's already lifting more than the ramp suggests in his comeback sessions, follow what he actually did.
    const recent = history(s, exId, true).filter((x) => x.ramp && x.startedAt >= s.ramp.startedAt);
    if (recent.length) {
      const tr = targetFrom(s, ex, exId, dayId, min, max, recent);
      if (tr.w != null && (t.w == null || tr.w > t.w)) t = { ...tr, fromRamp: true };
    }
  }
  if (ph) sets = Math.min(sets, ph.sets);
  const r = ex.measure === 'seconds' || ex.equipment === 'bodyweight' ? (t.beat ? Math.max(t.beat, min) : max) : max;
  return {
    exId, min, max, target: t,
    sets: Array.from({ length: sets }, () => ({ type: 'working', tw: t.w, w: t.w, r, done: false, skipped: false, at: null })),
  };
}

export function startSession(s, dayId) {
  const day = s.days.find((d) => d.id === dayId);
  const ph = rampPhase(s);
  return {
    id: uid('s'), type: 'lift', dayId: day.id, dayName: day.name, startedAt: Date.now(), endedAt: null, notes: '', source: 'app', ramp: ph ? ph.pct : null,
    blocks: day.slots.filter((sl) => s.exercises[sl.exId]).map((sl) => makeBlock(s, sl.exId, day.id, sl.sets, sl.min, sl.max)),
  };
}

// Flatten a finished active session into the stored form.
// With nothing logged there is no workout to save: returns null and leaves the rotation and ramp where they were.
export function finishSession(s, act) {
  const sets = [];
  if (!act.blocks.some((b) => b.sets.some((x) => x.done))) { s.active = null; return null; }
  act.blocks.forEach((b, order) => {
    let n = 0, wn = 0;
    for (const x of b.sets) {
      if (!x.done && !x.skipped) continue; // never-logged sets are dropped
      n++;
      if (x.type === 'working') wn++;
      sets.push({ exId: b.exId, order: order + 1, setNo: x.type === 'working' ? wn : n, type: x.type, tw: x.tw ?? null, tmin: b.min, tmax: b.max, w: x.w ?? null, r: x.r ?? null, at: x.at, skipped: !!x.skipped && !x.done });
    }
  });
  const sess = { id: act.id, type: 'lift', dayId: act.dayId, dayName: act.dayName, startedAt: act.startedAt, endedAt: Date.now(), notes: act.notes || '', source: 'app', ramp: act.ramp || null, sets };
  s.sessions.push(sess);
  s.active = null;
  if (s.ramp && !rampPhase(s)) s.ramp = null; // ramp finished: normal progression from here
  const i = s.days.findIndex((d) => d.id === act.dayId);
  if (i >= 0) s.nextDayId = s.days[(i + 1) % s.days.length].id;
  return sess;
}

// ---------- CSV ----------
export const CSV_COLUMNS = ['date', 'session_id', 'activity', 'plan_day', 'exercise', 'exercise_order', 'set_number', 'set_type', 'target_weight_kg', 'target_reps', 'weight_kg', 'reps', 'hit_target', 'est_1rm_kg', 'set_time', 'distance_km', 'duration_min', 'pace_min_per_km', 'class_type', 'effort_1_10', 'notes', 'source'];

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const hms = (t) => { if (!t) return ''; const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const cell = (v) => { if (v == null) return ''; const t = String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const r2 = (n) => Math.round(n * 100) / 100;

export function toCSV(s, from = null, to = null) {
  const rows = [CSV_COLUMNS];
  const sessions = [...s.sessions].sort((a, b) => a.startedAt - b.startedAt).filter((x) => (!from || ymd(x.startedAt) >= from) && (!to || ymd(x.startedAt) <= to));
  for (const x of sessions) {
    const base = { date: ymd(x.startedAt), session_id: x.id, activity: x.type, notes: [x.ramp ? `comeback ${x.ramp}%` : '', x.notes].filter(Boolean).join('; '), source: x.source || 'app' };
    if (x.type === 'lift') {
      for (const st of x.sets) {
        if (st.skipped) continue;
        const ex = s.exercises[st.exId];
        const isW = st.type === 'working';
        const secs = ex?.measure === 'seconds';
        const hit = isW && st.tmin != null && st.r != null ? (st.r >= st.tmin ? 'yes' : 'no') : '';
        const e1 = isW && !secs && st.w > 0 && st.r > 0 ? r2(st.w * (1 + st.r / 30)) : '';
        rows.push(CSV_COLUMNS.map((c) => ({ ...base, plan_day: x.dayName || '', exercise: ex?.name || '?', exercise_order: st.order, set_number: st.setNo, set_type: isW ? 'working' : 'warmup', target_weight_kg: isW ? st.tw : '', target_reps: isW && st.tmin != null ? `${st.tmin}-${st.tmax}` : '', weight_kg: st.w, reps: st.r, hit_target: hit, est_1rm_kg: e1, set_time: hms(st.at) }[c])));
      }
    } else if (x.type === 'run') {
      const min = x.run.sec / 60;
      rows.push(CSV_COLUMNS.map((c) => ({ ...base, distance_km: x.run.km, duration_min: r2(min), pace_min_per_km: x.run.km ? r2(min / x.run.km) : '' }[c])));
    } else if (x.type === 'class') {
      rows.push(CSV_COLUMNS.map((c) => ({ ...base, duration_min: x.cls.min, class_type: x.cls.kind, effort_1_10: x.cls.effort }[c])));
    }
  }
  return rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
}

// ---------- CSV parsing (for Hevy import) ----------
export function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.length > 1 || r[0] !== '');
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.replace(/^\uFEFF/, ''), r[i] ?? ''])));
}

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
export function parseHevyDate(t) {
  const m = /^(\d{1,2}) (\w{3}) (\d{4}), (\d{1,2}):(\d{2})/.exec(t.trim());
  if (m) return new Date(+m[3], MONTHS[m[2]], +m[1], +m[4], +m[5]).getTime();
  const d = Date.parse(t);
  return isNaN(d) ? null : d;
}

function guessEquipment(name, hasWeight) {
  if (/assisted/i.test(name)) return 'assisted';
  if (/barbell/i.test(name)) return 'barbell';
  if (/dumbbell/i.test(name)) return 'dumbbell';
  if (/cable|pulldown|pushdown|face pull/i.test(name)) return 'cable';
  if (/machine|pec deck|press horizontal/i.test(name)) return 'machine';
  return hasWeight ? 'machine' : 'bodyweight';
}

const isRunName = (n) => /treadmill|running|run\b|jog/i.test(n);

// Mark early lighter sets as warm-ups: Hevy exports every set as "normal".
export function markWarmups(sets) {
  const ws = sets.map((x) => x.w || 0);
  const max = Math.max(...ws);
  if (!max) return sets.map((x) => ({ ...x, type: 'working' }));
  const firstHeavy = ws.findIndex((w) => w >= 0.9 * max);
  return sets.map((x, i) => ({ ...x, type: i < firstHeavy && (x.w || 0) < 0.85 * max ? 'warmup' : 'working' }));
}

// Imports Hevy rows into s. Returns { sessions, sets, runs, skipped }.
export function importHevy(s, rows) {
  const groups = new Map();
  for (const r of rows) {
    if (!r.exercise_title || !r.start_time) continue;
    const key = `hevy:${r.start_time}|${r.title}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  let nSess = 0, nSets = 0, nRuns = 0, skipped = 0;
  for (const [key, rs] of groups) {
    if (s.imported[key]) { skipped++; continue; }
    const t = parseHevyDate(rs[0].start_time);
    const end = parseHevyDate(rs[0].end_time || '') || t;
    if (t == null) continue;
    const liftRows = [];
    for (const r of rs) {
      if (isRunName(r.exercise_title) || (r.distance_km && !r.weight_kg && !r.reps)) {
        if (!r.distance_km && !r.duration_seconds) continue;
        s.sessions.push({ id: uid('s'), type: 'run', startedAt: t + 1, endedAt: end, notes: r.exercise_title, source: 'hevy', run: { km: +r.distance_km || 0, sec: +r.duration_seconds || 0 } });
        nRuns++;
      } else liftRows.push(r);
    }
    if (liftRows.length) {
      const byEx = new Map();
      for (const r of liftRows) {
        if (!byEx.has(r.exercise_title)) byEx.set(r.exercise_title, []);
        byEx.get(r.exercise_title).push(r);
      }
      const sets = [];
      let order = 0;
      for (const [name, exRows] of byEx) {
        order++;
        const secs = exRows.every((r) => !r.reps && r.duration_seconds);
        let ex = findExercise(s, name);
        if (!ex) {
          ex = newExercise(name, guessEquipment(name, exRows.some((r) => r.weight_kg)), secs ? 'seconds' : 'reps');
          ex.archived = true; // history only, out of the way until he adds it to a plan
          s.exercises[ex.id] = ex;
        }
        const raw = exRows.map((r) => ({ w: r.weight_kg === '' ? null : +r.weight_kg, r: secs ? +r.duration_seconds : (r.reps === '' ? null : +r.reps), hevyType: r.set_type }));
        const typed = raw.some((x) => x.hevyType === 'warmup')
          ? raw.map((x) => ({ ...x, type: x.hevyType === 'warmup' ? 'warmup' : 'working' }))
          : markWarmups(raw);
        let wn = 0, n = 0;
        for (const x of typed) {
          if (x.r == null) continue;
          n++; if (x.type === 'working') wn++;
          sets.push({ exId: ex.id, order, setNo: x.type === 'working' ? wn : n, type: x.type, tw: null, tmin: null, tmax: null, w: x.w, r: x.r, at: null, skipped: false });
          nSets++;
        }
      }
      if (sets.length) {
        s.sessions.push({ id: uid('s'), type: 'lift', dayId: null, dayName: rs[0].title, startedAt: t, endedAt: end, notes: rs[0].description || '', source: 'hevy', sets });
        nSess++;
      }
    }
    s.imported[key] = true;
  }
  return { sessions: nSess, sets: nSets, runs: nRuns, skipped };
}

// ---------- backup ----------
export function backupJSON(s) {
  return JSON.stringify({ app: 'training-tracker', format: VERSION, savedAt: new Date().toISOString(), state: s });
}

export function restoreJSON(text) {
  const o = JSON.parse(text);
  if (o.app !== 'training-tracker' || !o.state || !Array.isArray(o.state.sessions)) throw new Error('This is not a training tracker backup file.');
  if (o.format > VERSION) throw new Error('This backup is from a newer version of the app.');
  return o.state;
}

// ---------- analytics ----------
export const e1rm = (w, r) => (w > 0 && r > 0 ? w * (1 + r / 30) : 0);
const DAY = 864e5;
const weekStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };

// Order matters: the first match wins, so the specific names come before the broad ones.
const MUSCLES = [
  ['Core', /crunch|plank|knee raise|(hanging|lying) leg raise|\babs?\b|sit.?up/i],
  ['Arms', /tricep|bicep|skull/i],
  ['Shoulders', /rear delt|reverse fly|front raise|lateral raise|face pull|upright/i],
  ['Back', /\brow\b|back extension/i],
  ['Legs', /squat|leg|lunge|deadlift|calf|hip (a|thrust)|split|romanian|rdl|glute/i],
  ['Chest', /bench|chest|fly|pec|push.?up|dip/i],
  ['Shoulders', /shoulder|overhead|arnold/i],
  ['Back', /pulldown|pull.?up|chin|shrug|pullover|rowing/i],
  ['Arms', /curl|pushdown|extension|kickback/i],
];
export const MUSCLE_GROUPS = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'];
export function muscleOf(name) { for (const [g, re] of MUSCLES) if (re.test(name)) return g; return 'Other'; }

const progressable = (ex) => ex && ex.measure === 'reps' && ex.equipment !== 'bodyweight';

// One point per lift session: best working-set estimated 1RM, plus the top set.
export function exerciseSeries(s, exId) {
  const pts = [];
  for (const x of s.sessions) {
    if (x.type !== 'lift') continue;
    const ws = x.sets.filter((y) => y.exId === exId && y.type === 'working' && !y.skipped && y.w > 0 && y.r > 0);
    if (!ws.length) continue;
    const top = ws.reduce((a, b) => (e1rm(b.w, b.r) > e1rm(a.w, a.r) ? b : a));
    pts.push({ t: x.startedAt, e1: Math.round(e1rm(top.w, top.r) * 10) / 10, w: top.w, r: top.r, ramp: !!x.ramp });
  }
  return pts.sort((a, b) => a.t - b.t);
}

// Latest, 4-week change, best ever and whether the lift has stalled.
export function liftSummary(s, exId, now = Date.now()) {
  const pts = exerciseSeries(s, exId).filter((p) => !p.ramp);
  if (!pts.length) return null;
  const last = pts[pts.length - 1];
  const best = pts.reduce((a, b) => (b.e1 >= a.e1 ? b : a));
  const old = [...pts].reverse().find((p) => p.t <= last.t - 28 * DAY);
  const change = old ? Math.round((last.e1 - old.e1) * 10) / 10 : null;
  const stalled = change != null && change <= 0;
  const isBest = last === best;
  return { last, best, change, stalled, isBest, sessions: pts.length, daysSince: Math.floor((now - last.t) / DAY) };
}

export function weeklyCounts(s, weeks = 12, now = Date.now()) {
  const start = weekStart(now) - (weeks - 1) * 7 * DAY;
  const out = Array.from({ length: weeks }, (_, i) => ({ week: start + i * 7 * DAY, lift: 0, run: 0, class: 0 }));
  for (const x of s.sessions) {
    const i = Math.floor((weekStart(x.startedAt) - start) / (7 * DAY) + 0.01);
    if (i >= 0 && i < weeks && out[i][x.type] != null) out[i][x.type]++;
  }
  return out;
}

export function muscleSets(s, days = 7, now = Date.now()) {
  const out = Object.fromEntries([...MUSCLE_GROUPS, 'Other'].map((g) => [g, 0]));
  for (const x of s.sessions) {
    if (x.type !== 'lift' || x.startedAt < now - days * DAY) continue;
    for (const y of x.sets) if (y.type === 'working' && !y.skipped) out[muscleOf(s.exercises[y.exId]?.name || '')]++;
  }
  return out;
}

export function consistency(s, now = Date.now()) {
  const lifts = s.sessions.filter((x) => x.type === 'lift').sort((a, b) => b.startedAt - a.startedAt);
  const last4 = s.sessions.filter((x) => x.startedAt >= now - 28 * DAY && x.type !== 'run').length;
  return { daysSinceLift: lifts[0] ? Math.floor((now - lifts[0].startedAt) / DAY) : null, perWeek4: Math.round((last4 / 4) * 10) / 10 };
}

export function recentRuns(s, n = 8) {
  return s.sessions.filter((x) => x.type === 'run' && x.run.km > 0 && x.run.sec > 0).sort((a, b) => a.startedAt - b.startedAt).slice(-n)
    .map((x) => ({ t: x.startedAt, km: x.run.km, pace: x.run.sec / 60 / x.run.km }));
}

// Exercises worth charting: plan exercises first, then anything else with history.
export function chartableExercises(s) {
  const inPlan = [...new Set(s.days.flatMap((d) => d.slots.map((sl) => sl.exId)))];
  const withHist = Object.values(s.exercises).filter((x) => progressable(x) && exerciseSeries(s, x.id).length >= 2).map((x) => x.id);
  return [...inPlan.filter((id) => progressable(s.exercises[id]) && withHist.includes(id)), ...withHist.filter((id) => !inPlan.includes(id))];
}
