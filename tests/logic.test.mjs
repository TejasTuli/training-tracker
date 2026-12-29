import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as L from '../logic.js';

// progression
let s = L.defaultState();
const bench = L.findExercise(s, 'Bench Press (Barbell)').id;
const push = s.days[0];
const mk = (t, sets) => s.sessions.push({ id: 'x'+t, type: 'lift', dayId: push.id, startedAt: t, sets: sets.map(([w, r], i) => ({ exId: bench, type: 'working', w, r, tmin: 6, tmax: 10, setNo: i+1 })) });
assert.equal(L.target(s, bench, push.id, 6, 10).reason, 'new');
mk(1, [[50, 10], [50, 10], [50, 10]]);
assert.deepEqual(L.target(s, bench, push.id, 6, 10).w, 52.5);
mk(2, [[52.5, 8], [52.5, 7], [52.5, 6]]);
assert.equal(L.target(s, bench, push.id, 6, 10).w, 52.5);
mk(3, [[52.5, 6], [52.5, 5], [52.5, 5]]);
assert.equal(L.target(s, bench, push.id, 6, 10).reason, 'miss');
mk(4, [[52.5, 6], [52.5, 5], [52.5, 4]]);
const d = L.target(s, bench, push.id, 6, 10); assert.equal(d.reason, 'down'); assert.equal(d.w, 47.5);
// assisted is logged as net load, so it goes up like any lift
const pu = L.findExercise(s, 'Pull Up (Assisted)').id;
s.sessions.push({ id: 'p', type: 'lift', dayId: null, startedAt: 9, sets: [[30,10],[30,10],[30,10]].map(([w,r]) => ({ exId: pu, type: 'working', w, r })) });
assert.equal(L.target(s, pu, s.days[3].id, 6, 10).w, 35); // net load: higher = harder
// session flow + rotation
s = L.defaultState();
s.active = L.startSession(s, s.days[0].id);
s.active.blocks[0].sets.forEach((x) => { x.done = true; x.at = Date.now(); });
s.active.blocks[0].sets.unshift({ type: 'warmup', w: 20, r: 10, done: true, at: Date.now() });
L.finishSession(s, s.active);
assert.equal(s.nextDayId, s.days[1].id);
assert.equal(s.sessions[0].sets.length, 4);
s.sessions.push({ id: 'r', type: 'run', startedAt: Date.now(), run: { km: 3, sec: 1050 } });
s.sessions.push({ id: 'c', type: 'class', startedAt: Date.now(), cls: { kind: 'Boxing', min: 60, effort: 8 } });
const csv = L.toCSV(s);
const rows = L.parseCSV(csv);
assert.equal(rows.length, 6);
assert.equal(rows[0].set_type, 'warmup'); assert.equal(rows[0].hit_target, '');
assert.equal(rows[4].pace_min_per_km, '5.83');
assert.equal(rows[5].class_type, 'Boxing');
// backup round trip
assert.equal(L.restoreJSON(L.backupJSON(s)).sessions.length, 3);
// Hevy import of the real export (local file, never shipped)
const f = process.argv[2];
if (f) {
  const h = L.defaultState();
  const res = L.importHevy(h, L.parseCSV(fs.readFileSync(f, 'utf8')));
  console.log('import', res);
  const again = L.importHevy(h, L.parseCSV(fs.readFileSync(f, 'utf8')));
  assert.equal(again.sessions, 0);
  for (const day of h.days) for (const sl of day.slots) {
    const t = L.target(h, sl.exId, day.id, sl.min, sl.max);
    console.log(day.name.padEnd(6), h.exercises[sl.exId].name.padEnd(34), String(t.w ?? '-').padEnd(6), t.reason, '| last:', L.lastTimeText(h, sl.exId));
  }
  const dl = h.sessions.find(x => x.startedAt === L.parseHevyDate('6 Dec 2026, 18:21'));
  console.log(dl.sets.slice(0,3));
}
console.log('all tests passed');
// comeback ramp
{
  const s2 = L.defaultState();
  const b = L.findExercise(s2, 'Bench Press (Barbell)').id;
  s2.sessions.push({ id: 'h', type: 'lift', dayId: null, startedAt: 1, sets: [[50,8],[50,8],[50,7]].map(([w,r]) => ({ exId: b, type: 'working', w, r })) });
  L.startRamp(s2);
  for (let i = 0; i < 9; i++) {
    const a = L.startSession(s2, s2.days[0].id);
    const blk = a.blocks[0];
    if (i === 0) { assert.equal(blk.target.w, 30); assert.equal(blk.sets.length, 2); }
    if (i === 3) assert.equal(blk.target.w, 37.5);
    if (i === 6) assert.equal(blk.target.w, 45);
    blk.sets.forEach((x) => { x.done = true; });
    a.startedAt = Date.now() + i; L.finishSession(s2, a);
  }
  assert.equal(s2.ramp, null);
  const after = L.startSession(s2, s2.days[0].id);
  assert.equal(after.blocks[0].target.w, 50); // back to pre-break baseline
  console.log('ramp ok');
}
// analytics
{
  assert.equal(L.muscleOf('Leg Extension (Machine)'), 'Legs');
  assert.equal(L.muscleOf('Triceps Extension (Dumbbell)'), 'Arms');
  assert.equal(L.muscleOf('Bench Press (Barbell)'), 'Chest');
  assert.equal(L.muscleOf('Face Pull'), 'Shoulders');
  assert.equal(L.muscleOf('Lat Pulldown (Cable)'), 'Back');
  assert.equal(L.muscleOf('Hip Adduction (Machine)'), 'Legs');
  const f = process.argv[2];
  if (f) {
    const h = L.defaultState(); L.importHevy(h, L.parseCSV(fs.readFileSync(f, 'utf8')));
    const now = L.parseHevyDate('7 Dec 2026, 10:00');
    const b = L.findExercise(h, 'Bench Press (Barbell)').id;
    console.log('bench', L.liftSummary(h, b, now));
    console.log('weeks', L.weeklyCounts(h, 6, now).map((w) => w.lift).join(','));
    console.log('muscles 28d', L.muscleSets(h, 28, now));
    console.log('chartable', L.chartableExercises(h).map((id) => h.exercises[id].name).slice(0, 8));
  }
  console.log('analytics ok');
}
// real backup (Hevy not imported): ramp sessions give targets; assisted net load goes up
{
  const f = process.env.BACKUP || '';
  if (fs.existsSync(f)) {
    const st = L.restoreJSON(fs.readFileSync(f, 'utf8'));
    const up = st.days.find((d) => d.name === 'Upper');
    const a = L.startSession(st, up.id);
    for (const b of a.blocks) console.log('next Upper', st.exercises[b.exId].name.padEnd(30), b.target.w, b.target.reason, b.sets.length, 'sets');
    const pu = a.blocks.find((b) => st.exercises[b.exId].name === 'Pull Up (Assisted)');
    assert.equal(pu.target.w, 46); // heaviest weight 41x10, 41x10 at top of 6-10 -> +5
  }
}
// same backup after importing Hevy: full-weight history scaled by the ramp (now 75%)
{
  const f = process.env.BACKUP || '';
  const hv = process.argv[2];
  if (fs.existsSync(f) && hv) {
    const st = L.restoreJSON(fs.readFileSync(f, 'utf8'));
    L.importHevy(st, L.parseCSV(fs.readFileSync(hv, 'utf8')));
    console.log('ramp now', L.rampPhase(st));
    for (const name of ['Push', 'Upper']) {
      const a = L.startSession(st, st.days.find((d) => d.name === name).id);
      for (const b of a.blocks) console.log('w/ hevy', name, st.exercises[b.exId].name.padEnd(30), b.target.w, b.target.reason, b.target.base ?? '');
    }
  }
}
// muscle groups: names from a real Hevy export that were filed under the wrong muscle
{
  const want = {
    'Rear Delt Reverse Fly (Machine)': 'Shoulders', 'Reverse Fly Single Arm (Cable)': 'Shoulders', 'Front Raise (Cable)': 'Shoulders',
    'Chest Supported Incline Row (Dumbbell)': 'Back', 'Iso-Lateral Row (Machine)': 'Back', 'Iso-Lateral Low Row': 'Back', 'Back Extension (Hyperextension)': 'Back',
    'Hip Thrust (Dumbbell)': 'Legs', 'Hanging Leg Raise': 'Core', 'Overhead Triceps Extension (Cable)': 'Arms',
    // and these must stay where they were
    'Lateral Raise (Machine)': 'Shoulders', 'Upright Row (Barbell)': 'Shoulders', 'Chest Fly (Machine)': 'Chest', 'Leg Press (Machine)': 'Legs',
    'Standing Calf Raise (Machine)': 'Legs', 'Overhead Press (Barbell)': 'Shoulders', 'Incline Bench Press (Dumbbell)': 'Chest', 'Hanging Knee Raise': 'Core',
    'Hip Abduction (Machine)': 'Legs', 'Chest Press (Machine)': 'Chest', 'Face Pull': 'Shoulders', 'T Bar Row': 'Back',
  };
  const got = Object.fromEntries(Object.keys(want).map((n) => [n, L.muscleOf(n)]));
  assert.deepEqual(got, want);
  console.log('muscles ok');
}
// finishing a workout with nothing logged must not use up a comeback session or move the rotation on
{
  const e = L.defaultState();
  L.startRamp(e);
  e.active = L.startSession(e, e.days[0].id);
  assert.equal(L.finishSession(e, e.active), null);
  assert.equal(e.active, null);
  assert.equal(e.sessions.length, 0);
  assert.equal(e.nextDayId, e.days[0].id);
  assert.equal(L.rampPhase(e).session, 1);
  // only skipped sets counts as nothing logged too
  e.active = L.startSession(e, e.days[0].id);
  e.active.blocks[0].sets.forEach((x) => { x.skipped = true; });
  assert.equal(L.finishSession(e, e.active), null);
  assert.equal(L.rampPhase(e).session, 1);
  console.log('empty finish ok');
}
