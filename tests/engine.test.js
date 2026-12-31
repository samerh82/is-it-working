import test from 'node:test';
import assert from 'node:assert/strict';
import { lifts, decide, toUnit, guessStep, guessRange } from '../web/engine.js';
import { propose, groupLifts, fitRange } from '../web/engine.js';
import { sample, sampleRoutines } from '../web/sample.js';
import { preview, apply, reverse, routineRange, routineSets, body, toKg, joinUndo, warmups, pattern, equal, routineTop } from '../web/routine.js';

const NOW = Date.parse('2027-01-10T12:00:00Z');
// rows: [days ago, [[kg, reps, type?, rpe?], ...]]
const make = (rows, title = 'Bench Press (Barbell)', unit = 'kg') => lifts(rows.map(([d, sets]) => ({ title: 'Push', start: new Date(NOW - d * 86400000).toISOString(),
  exercises: [{ id: 'x', title, sets: sets.map(([kg, reps, type = 'normal', rpe = null]) => ({ kg, reps, type, rpe })) }] })), unit)[0];
const run = (rows, o = {}, title) => decide(make(rows, title, o.unit), { now: NOW, range: [5, 8], step: 2.5, ...o });
const x3 = (kg, a, b = a, c = b) => [[kg, a], [kg, b], [kg, c]];

test('every set at the top of the range: one step up', () => { const r = run([[9, x3(80, 7)], [2, x3(80, 8)]]); assert.equal(r.verdict, 'add'); assert.equal(r.weight, 82.5); });
test('some sets short: stay', () => { const r = run([[9, x3(80, 7)], [2, x3(80, 8, 8, 7)]]); assert.equal(r.verdict, 'stay'); assert.equal(r.weight, 80); assert.match(r.reason, /1 set still under 8/); });
test('fewer sets than usual do not earn weight', () => assert.equal(run([[16, x3(80, 7)], [9, x3(80, 7)], [2, [[80, 8]]]]).verdict, 'stay'));
test('one top set with lighter back-off sets works', () => assert.equal(run([[9, [[80, 7], [70, 8]]], [2, [[80, 8], [70, 8]]]]).weight, 82.5));
test('one bad day: stay; twice at the same weight: about 10% lighter', () => {
  assert.equal(run([[9, x3(80, 6)], [2, x3(80, 4)]]).verdict, 'stay');
  const r = run([[16, x3(80, 6)], [9, x3(80, 4)], [2, x3(80, 4)]]); assert.equal(r.verdict, 'lighter'); assert.equal(r.weight, 70);
});
test('two misses at different weights are not "twice"', () => assert.equal(run([[9, x3(77.5, 4)], [2, x3(80, 4)]]).verdict, 'stay'));
test('low reps after a big jump or after time off are excused', () => {
  assert.match(run([[9, x3(80, 8)], [2, x3(100, 3)]]).reason, /big jump/);
  assert.match(run([[40, x3(80, 4)], [2, x3(80, 4)]]).reason, /days off/);
});
test('earned weight long ago: repeat first', () => { const r = run([[40, x3(80, 7)], [30, x3(80, 8)]]); assert.equal(r.verdict, 'stay'); assert.equal(r.weight, 80); });
test('one session or an assisted lift: no number', () => {
  assert.equal(run([[2, x3(80, 8)]]).weight, null);
  assert.equal(run([[9, x3(30, 8)], [2, x3(30, 8)]], {}, 'Pull Up (Assisted)').verdict, 'unknown');
});
test('warm-up and drop sets are ignored', () => assert.equal(run([[9, x3(80, 7)], [2, [[100, 1, 'warmup'], ...x3(80, 8), [60, 3, 'dropset']]]]).weight, 82.5));
test('bodyweight, timed and empty sets give no lift', () => assert.equal(make([[2, [[null, 10], [0, 10], [20, null]]]]), undefined));
test('never goes to zero or below', () => assert.equal(run([[9, x3(2, 3)], [2, x3(2, 3)]]).weight, 2));
test('a weight used before, inside the step, is preferred', () => assert.equal(run([[20, x3(81, 8)], [9, x3(80, 7)], [2, x3(80, 8)]]).weight, 81));
test('pounds come back as the plates people load', () => {
  for (const lb of [45, 95, 135, 142.5, 185, 225, 315]) assert.equal(toUnit(Math.round(lb / 2.2046226218 * 100) / 100, 'lbs'), lb);
  assert.equal(run([[9, x3(61.23, 7)], [2, x3(61.23, 8)]], { unit: 'lbs', step: 5 }).weight, 140);
});
test('step is learned from top weights, not from warm-ups or pyramids', () => {
  assert.equal(guessStep(make([[30, [[40, 8], [60, 8], [80, 8]]], [20, x3(82.5, 8)], [9, x3(85, 8)]]).sessions), 2.5);
  assert.equal(guessStep(make([[9, [[40, 8], [60, 8], [80, 8]]], [2, [[40, 8], [60, 8], [80, 8]]]]).sessions), null);
});
test('range guess covers what the user reaches', () => {
  assert.deepEqual(guessRange(make([[9, x3(80, 5)], [2, x3(80, 5)]]).sessions), [3, 5]);
  assert.deepEqual(guessRange(make([[9, x3(20, 12, 11, 10)], [2, x3(20, 12, 12, 11)]]).sessions), [8, 12]);
});
test('guesses, missing RPE and a big step are admitted', () => {
  const r = decide(make([[9, x3(10, 10)], [2, x3(10, 10)]]), { now: NOW });
  const t = r.unsure.join(' '); for (const w of ['guess from your recent sets', 'common step', '25%', 'no RPE', 'only 2 sessions']) assert.ok(t.includes(w), w);
});
test('the same lift twice in one workout is one session', () => {
  const s = new Date(NOW - 864e5).toISOString(), e = { id: 'x', title: 'Row', sets: [{ kg: 50, reps: 8, type: 'normal' }] };
  assert.equal(lifts([{ title: 'A', start: s, exercises: [e, e] }], 'kg')[0].sessions.length, 1);
});
test('the example shows every kind of answer', () => assert.deepEqual([...new Set(lifts(sample(), 'kg').map(l => decide(l, { range: routineRange(sampleRoutines().find(r => r.id === l.routine), l.id) || undefined }).verdict))].sort(), ['add', 'lighter', 'stay', 'unknown']));
test('any mix of sets gives a sane answer', () => {
  let seed = 7; const rnd = n => (seed = seed * 16807 % 2147483647) % n;
  for (let i = 0; i < 3000; i++) {
    const rows = Array.from({ length: 1 + rnd(6) }, (_, k) => [90 - k * (1 + rnd(14)), Array.from({ length: 1 + rnd(5) }, () => [1 + rnd(200) / 2, 1 + rnd(25), ['normal', 'failure', 'warmup'][rnd(3)]])]);
    const l = make(rows); if (!l) continue;
    const r = decide(l, { now: NOW }), top = r.top;
    if (r.verdict === 'unknown') assert.equal(r.weight, null);
    else { assert.ok(r.weight > 0 && Number.isFinite(r.weight)); assert.equal(Math.sign(r.weight - top), { add: 1, stay: 0, lighter: -1 }[r.verdict]); }
  }
});

test('a range is proposed only when one weight step is too big for it', () => {
  assert.equal(propose([5, 8], 80, 2.5), null); assert.equal(propose([6, 10], 20, 2.5), null);
  const p = propose([8, 12], 10, 2.5); assert.deepEqual(p.range, [8, 16]); assert.match(p.why, /25% heavier.*about 8 reps.*under 8/);
  assert.equal(propose([10, 15], 1, 5), null); assert.equal(propose([15, 20], 4, 2.5), null); assert.equal(propose([20, 30], 1, 5), null);
});
test('using the proposal settles it: no second proposal follows', () => { for (let w = 1; w < 60; w++) for (const st of [1, 2.5, 5]) { const p = propose([8, 12], w, st); if (p) assert.equal(propose(p.range, w, st), null); } });
test('range: yours, then the routine, then a guess', () => {
  const R = sampleRoutines()[0]; assert.deepEqual(routineRange(R, 'bench'), [5, 8]); assert.equal(routineRange(R, 'ohp'), null); assert.equal(routineRange(undefined, 'x'), null);
  assert.equal(run([[9, x3(80, 7)], [2, x3(80, 8)]], { rangeFrom: 'routine' }).rangeFrom, 'routine'); assert.equal(decide(make([[9, x3(80, 7)], [2, x3(80, 8)]]), { now: NOW }).rangeFrom, 'sets');
  assert.equal(run([[9, x3(80, 5)], [2, x3(80, 5)]], { range: [5, 5] }).verdict, 'add');
});
const rt = (...sets) => ({ id: 'r', title: 'R', exercises: [{ exercise_template_id: 'x', title: 'X', sets: sets.map(([weight_kg, type = 'normal']) => ({ type, weight_kg, rep_range: null })) }] });
const res = (weight, verdict = 'add') => [{ id: 'x', weight, verdict, old: false }];
test('preview: warm-ups and lighter sets stay, empty weights are filled, equal weights are not sent', () => {
  const p = preview(rt([40, 'warmup'], [80], [80], [60]), res(82.5), 'kg'); assert.deepEqual(p[0].changes.map(c => c.set), [1, 2]); assert.equal(p[0].lighterStay, true);
  assert.equal(preview(rt([null], [null]), res(20), 'kg')[0].from, null); assert.deepEqual(preview(rt([80], [80]), res(80, 'stay'), 'kg'), []);
  assert.deepEqual(preview(rt([80]), [{ ...res(82.5)[0], old: true }], 'kg'), []); assert.deepEqual(preview(rt([80]), res(null, 'unknown'), 'kg'), []);
});
test('pounds survive the trip to Hevy and back', () => { for (const lb of [45, 137.5, 140, 225]) { assert.equal(toUnit(toKg(lb, 'lbs'), 'lbs'), lb); assert.deepEqual(preview(rt([toKg(lb, 'lbs')]), res(lb), 'lbs'), []); } });
test('apply then reverse gives the same routine; empty weights become empty again', () => {
  const r = rt([null], [80]), c = preview(r, res(82.5), 'kg')[0].changes; assert.deepEqual(apply(apply(r, c, true).routine, reverse(c), false).routine, r); assert.equal(apply(rt([70], [70]), c, true), null);
});
test('the body sent to Hevy never has an empty rep range and keeps a folder', () => { const b = body({ ...rt([80]), folder_id: 3 }).routine; assert.ok(!('rep_range' in b.exercises[0].sets[0])); assert.equal(b.folder_id, 3); });
test('two sends close together undo as one; an old send does not', () => {
  const c = (id, from, to) => ({ id, nth: 0, set: 0, from, to }), first = { at: new Date(NOW - 60e3).toISOString(), changes: [c('a', 80, 82.5), c('b', 20, 22)] };
  assert.deepEqual(joinUndo(first, [c('a', 82.5, 85), c('d', 5, 6)], NOW).changes, [c('b', 20, 22), c('a', 80, 85), c('d', 5, 6)]);
  assert.deepEqual(joinUndo(first, [c('a', 82.5, 85)], NOW + 864e5).changes, [c('a', 82.5, 85)]); assert.deepEqual(joinUndo(undefined, [c('a', 1, 2)]).changes, [c('a', 1, 2)]);
});
test('sets: the routine decides, else what you usually do; all of them must reach the top', () => {
  assert.equal(run([[9, x3(80, 7)], [2, x3(80, 8)]]).sets, 3); const r = run([[9, x3(80, 7)], [2, x3(80, 8)]], { sets: 4 });
  assert.equal(r.sets, 4); assert.equal(r.verdict, 'stay'); assert.match(r.reason, /3 sets instead of the 4 in your routine/); assert.equal(run([[2, x3(80, 8)]]).sets, 3);
  assert.equal(routineSets(rt([40, 'warmup'], [80], [80], [60]), 'x'), 2); assert.equal(routineSets(rt([null], [null]), 'x'), 2); assert.equal(routineSets(undefined, 'x'), null); assert.equal(routineSets(rt([80]), 'other'), null);
});

// --- warm-up sets ---
const lifted = (id, title, kg, warm) => ({ exercise_template_id: id, title, sets: [...(warm ? [{ type: 'warmup', weight_kg: warm, reps: 5, rep_range: null }] : []), ...[1, 2, 3].map(() => ({ type: 'normal', weight_kg: kg, reps: 8, rep_range: null }))] });
const DAY1 = (warm) => ({ id: 'r', title: 'Full', exercises: [lifted('leg', 'Leg Press', 100), lifted('bp', 'Bench Press (Barbell)', 80, warm), lifted('ip', 'Incline Bench Press (Dumbbell)', 30), lifted('row', 'Seated Cable Row', 60), lifted('curl', 'Bicep Curl', 15)] });
const R1 = [['leg', 105, 5], ['bp', 82.5, 2.5], ['row', 60, 5]].map(([id, weight, step]) => ({ id, weight, step, verdict: 'add', old: false }));
test('warm-ups: first push, pull and leg lift only, from the new weight, on weights the gym has', () => {
  const w = warmups(DAY1(), R1, 'kg'); assert.deepEqual(w.map(x => [x.id, ...x.sets.map(s => s.weight + 'x' + s.reps)]), [['leg', '50x5', '75x3'], ['bp', '60x4'], ['row', '45x4']]);
  assert.deepEqual(warmups(DAY1(40), R1, 'kg').map(x => x.id), ['leg', 'row'], 'your own warm-ups stay, and no other push gets one');
  for (const [t, k] of [['Lat Pulldown (Cable)', 'pull'], ['Pull Up (Assisted)', 'pull'], ['Upright Row', null], ['Straight Arm Lat Pulldown', null], ['Seated Overhead Press', 'push'], ['Triceps Pressdown', null], ['Romanian Deadlift', 'leg'], ['Leg Extension', null]]) assert.equal(pattern(t), k, t);
  const light = { exercises: [lifted('bp', 'Bench Press (Barbell)', 25), lifted('row', 'Dumbbell Row', 5)] }; assert.deepEqual(warmups(light, [], 'kg'), [], 'never under the empty bar or 5 kg');
});
test('warm-ups always go up in weight, stay under the working weight, and never repeat', () => {
  for (let kg = 2.5; kg < 200; kg += 2.5) for (const step of [1, 2.5, 5, 7]) for (const w of warmups({ exercises: [lifted('leg', 'Leg Press', kg)] }, [{ id: 'leg', weight: kg, step, old: false }], 'kg')) { const l = w.sets.map(s => s.weight); assert.ok(l.every((x, i) => x > 5 && x < kg && (!i || x > l[i - 1])), kg + ' ' + step + ' ' + l); }
});
test('send weights and warm-ups, undo gives back the same routine', () => {
  const r = DAY1(), w = warmups(r, R1, 'kg'), c = preview(r, R1, 'kg').flatMap(x => x.changes), sent = apply(r, c, true, w).routine;
  assert.deepEqual(sent.exercises[0].sets.map(s => s.type[0] + s.weight_kg), ['w50', 'w75', 'n105', 'n105', 'n105']); assert.equal(sent.exercises[4].sets.length, 3);
  const back = apply(sent, reverse(c), false, w); assert.equal(back.skipped, 0); assert.ok(equal(back.routine, r)); assert.equal(apply(sent, [], true, w), null, 'not twice');
});
test('undo after you changed our warm-up: yours stays, the weights still come back', () => {
  const r = DAY1(), w = warmups(r, R1, 'kg'), c = preview(r, R1, 'kg').flatMap(x => x.changes), sent = apply(r, c, true, w).routine; sent.exercises[0].sets[1].weight_kg = 80;
  const back = apply(sent, reverse(c), false, w); assert.equal(back.skipped, 1); assert.deepEqual(back.routine.exercises[0].sets.map(s => s.weight_kg), [50, 80, 100, 100, 100]); assert.deepEqual(back.routine.exercises[1].sets.map(s => s.weight_kg), [80, 80, 80]);
});
test('warm-ups first, weights a minute later: one undo takes both back', () => {
  const r = DAY1(), w = warmups(r, R1, 'kg'), one = apply(r, [], true, w).routine, first = { at: new Date(NOW - 60e3).toISOString(), ...joinUndo(undefined, [], NOW, w) };
  const c = preview(one, R1, 'kg').flatMap(x => x.changes); assert.equal(c[0].set, 2); const two = apply(one, c, true).routine, u = joinUndo(first, c, NOW); assert.equal(u.changes[0].set, 0);
  assert.ok(equal(apply(two, reverse(u.changes), false, u.add).routine, r));
});

test('routines you left go to the older lifts, counted from your latest workout', () => {
  const r = (id, routine, days, old = days > 60) => ({ id, routine, days, old }), names = g => [...g.groups.keys()], ids = g => g.old.map(x => x.id);
  const all = [r('z', 'gone', 42), r('a', 'A', 0), r('b', 'B', 2), r('c', 'rare', 28), r('old', 'A', 70)];
  let g = groupLifts(all); assert.deepEqual(names(g), ['A', 'B', 'rare']); assert.deepEqual(ids(g).sort(), ['old', 'z']);
  assert.equal(g.groups.get('A').length, 1);
  g = groupLifts(all.map(x => ({ ...x, days: x.days + 15 })).map(x => ({ ...x, old: x.days > 60 }))); assert.deepEqual(names(g), ['A', 'B', 'rare']);      // after a holiday the same list
  g = groupLifts(all, id => id === 'gone'); assert.ok(names(g).includes('gone'));                       // an Undo waits there
  assert.deepEqual(groupLifts([]), { groups: new Map(), old: [] });
});

test('a weight you already raised in your routine counts, not our guess of the step', () => {
  const earned = [[9, x3(60, 7)], [2, x3(60, 8)]], go = planned => run(earned, { planned });
  let r = go(65); assert.equal(r.weight, 65); assert.equal(r.ready, true); assert.match(r.reason, /already has 65 kg/); assert.equal(r.verdict, 'add');
  for (const p of [60, 55, null, 100]) { r = go(p); assert.equal(r.weight, 62.5); assert.ok(!r.ready); }
  r = run([[9, x3(5, 7)], [2, x3(5, 8)]], { planned: 7.5 }); assert.equal(r.weight, 7.5);                     // one step can be over 30% on small weights
  r = run([[9, x3(60, 7)], [2, x3(60, 7)]], { planned: 65 }); assert.equal(r.verdict, 'stay'); assert.equal(r.weight, 60);
  const rt = { exercises: [{ exercise_template_id: 'x', sets: [{ type: 'warmup', weight_kg: 90 }, { type: 'normal', weight_kg: 60 }, { type: 'normal', weight_kg: 65 }] }] };
  assert.equal(routineTop(rt, 'x', 'kg'), 65); assert.equal(routineTop(rt, 'y', 'kg'), null); assert.equal(routineTop(undefined, 'x', 'kg'), null); assert.equal(routineTop(rt, 'x', 'lbs'), toUnit(65, 'lbs'));
});

test('light dumbbells: small steps, one rep short is no failure, never 30 reps', () => {
  const o = { step: undefined }, fly = (reps, extra) => run([[9, x3(4, reps)], [2, x3(4, reps)]], { ...o, range: [15, 20], ...extra });
  let r = fly(14); assert.equal(r.verdict, 'stay'); assert.equal(r.weight, 4); assert.equal(r.step, 1); assert.ok(!r.proposal || r.proposal.range[1] <= 20);
  r = fly(10, { kept: true }); assert.equal(r.verdict, 'lighter'); assert.equal(r.weight, 3);
  r = fly(10, { kept: true, step: 2.5 }); assert.equal(r.verdict, 'stay'); assert.equal(r.weight, 4); assert.match(r.reason, /far too light/);
  r = run([[9, x3(6.15, 15)], [2, x3(6.15, 15)]], { ...o, range: [15, 15] }); assert.equal(r.verdict, 'add'); assert.equal(r.weight, 7.15);
  r = run([[9, x3(5, 4)], [2, x3(5, 4)]], { ...o, range: [5, 8] }); assert.equal(r.verdict, 'lighter');                       // low reps: one short still counts
  assert.equal(run([[9, x3(15, 10)], [2, x3(15, 10)]], { ...o, unit: 'kg' }).step, 2.5);
});
test('a guessed range is no target you missed', () => {
  const g = rows => run(rows, { range: undefined, step: undefined });
  let r = g([[30, x3(3, 18)], [23, x3(3, 18)], [16, x3(3, 18)], [9, x3(4, 12)], [2, x3(4, 12)]]); assert.equal(r.verdict, 'stay'); assert.match(r.reason, /New weight/);
  r = g([[30, x3(4, 18)], [23, x3(4, 18)], [16, x3(4, 18)], [9, x3(4, 12)], [2, x3(4, 12)]]); assert.equal(r.verdict, 'lighter'); assert.equal(r.weight, 3);
});

test('far under your own target twice: ask, do not just say go lighter', () => {
  const o = { range: [15, 30], step: 5 }, rows = [[9, x3(35, 9)], [2, x3(35, 9)]];
  let r = run(rows, o); assert.deepEqual(r.ask.range, [8, 12]); assert.equal(r.verdict, 'stay'); assert.equal(r.weight, 35); assert.match(r.reason, /target is 15–30 reps, but you do 9/);
  r = run(rows, { ...o, kept: true }); assert.ok(!r.ask); assert.equal(r.verdict, 'lighter'); assert.equal(r.weight, 30);
  r = run(rows, { ...o, range: [8, 12] }); assert.ok(!r.ask); assert.equal(r.verdict, 'stay');
  assert.ok(!run([[9, x3(30, 16)], [2, x3(35, 9)]], o).ask);                                                  // once is a bad day
  assert.ok(!run([[9, x3(35, 13)], [2, x3(35, 13)]], o).ask); assert.ok(!run([[9, x3(80, 3)], [2, x3(80, 3)]], { range: [5, 8] }).ask);      // close by: no question
  assert.ok(!run(rows, { range: undefined }).ask);                                                            // our own guess is not your target
  assert.deepEqual([4, 5, 8, 9, 10, 12, 14].map(fitRange), [[3, 5], [5, 8], [6, 10], [8, 12], [8, 12], [10, 15], [10, 15]]);
  for (let n = 3; n < 30; n++) { const [a, b] = fitRange(n); assert.ok(a <= n && n <= b, String(n)); }
  const rt = { exercises: [{ exercise_template_id: 'x', title: 'Row', sets: [{ type: 'normal', weight_kg: 40 }] }] }; assert.deepEqual(preview(rt, [{ ...run(rows, o), id: 'x' }], 'kg'), []);
});

test('a picked target goes to the routine and back; other ranges, warm-ups and sets without a range stay', () => {
  const set = (type, kg, a, b) => ({ type, weight_kg: kg, rep_range: a ? { start: a, end: b } : null }), sets = [set('warmup', 20, 5, null), set('normal', 35, 15, 30), set('normal', 35, 15, 30), set('normal', 30, 6, 8), set('normal', 35)];
  const r = { exercises: [{ exercise_template_id: 'x', title: 'Pulldown', sets }] }, res = (weight, newTarget) => [{ id: 'x', weight, verdict: 'stay', newTarget }];
  let [row] = preview(r, res(35, [8, 12]), 'kg'); assert.equal(row.weight, false); assert.deepEqual(row.reps, { from: [15, 30], to: [8, 12] }); assert.deepEqual(row.changes.map(c => [c.set, c.kind]), [[1, 'reps'], [2, 'reps']]);
  let sent = apply(r, row.changes, true).routine; assert.deepEqual(sent.exercises[0].sets.map(s => s.rep_range?.start ?? null), [5, 8, 8, 6, null]); assert.deepEqual(sent.exercises[0].sets.map(s => s.weight_kg), [20, 35, 35, 30, 35]);
  assert.deepEqual(apply(sent, reverse(row.changes), false).routine, r); assert.equal(apply(sent, row.changes, true), null, 'not twice'); assert.deepEqual(preview(sent, res(35, [8, 12]), 'kg'), []);
  assert.deepEqual(preview(r, res(35, null), 'kg'), []); assert.deepEqual(preview(r, res(35, [15, 30]), 'kg'), []); assert.deepEqual(preview({ exercises: [{ ...r.exercises[0], sets: [set('normal', 35)] }] }, res(35, [8, 12]), 'kg'), []);
  [row] = preview(r, res(30, [8, 12]), 'kg'); assert.equal(row.weight, true); assert.equal(row.changes.length, 5); sent = apply(r, row.changes, true).routine; assert.deepEqual(apply(sent, reverse(row.changes), false).routine, r);
  // reps first, the weight later: one Undo brings both back
  const one = preview(r, res(35, [8, 12]), 'kg')[0].changes, mid = apply(r, one, true).routine, two = preview(mid, res(30, [8, 12]), 'kg')[0].changes, u = joinUndo({ at: new Date(NOW - 60e3).toISOString(), changes: one, add: [] }, two, NOW);
  assert.deepEqual(apply(apply(mid, two, true).routine, reverse(u.changes), false).routine, r);
  sent = apply(r, one, true).routine; sent.exercises[0].sets[1].rep_range = { start: 10, end: 12 }; const back = apply(sent, reverse(one), false); assert.equal(back.skipped, 1); assert.deepEqual(back.routine.exercises[0].sets.map(s => s.rep_range?.start ?? null), [5, 10, 15, 6, null]);
});
