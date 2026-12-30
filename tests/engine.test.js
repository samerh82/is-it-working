import test from 'node:test';
import assert from 'node:assert/strict';
import { lifts, decide, toUnit, guessStep, guessRange } from '../public/engine.js';
import { propose } from '../public/engine.js';
import { sample, sampleRoutines } from '../public/sample.js';
import { preview, apply, reverse, routineRange, routineSets, body, toKg, joinUndo } from '../public/routine.js';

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
test('the example shows every kind of answer', () => assert.deepEqual([...new Set(lifts(sample(), 'kg').map(l => decide(l).verdict))].sort(), ['add', 'lighter', 'stay', 'unknown']));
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
  assert.deepEqual(propose([10, 15], 1, 5).range, [10, 30]); assert.equal(propose([20, 30], 1, 5), null);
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
  assert.deepEqual(joinUndo(first, [c('a', 82.5, 85), c('d', 5, 6)], NOW), [c('b', 20, 22), c('a', 80, 85), c('d', 5, 6)]);
  assert.deepEqual(joinUndo(first, [c('a', 82.5, 85)], NOW + 864e5), [c('a', 82.5, 85)]); assert.deepEqual(joinUndo(undefined, [c('a', 1, 2)]), [c('a', 1, 2)]);
});
test('sets: the routine decides, else what you usually do; all of them must reach the top', () => {
  assert.equal(run([[9, x3(80, 7)], [2, x3(80, 8)]]).sets, 3); const r = run([[9, x3(80, 7)], [2, x3(80, 8)]], { sets: 4 });
  assert.equal(r.sets, 4); assert.equal(r.verdict, 'stay'); assert.match(r.reason, /3 sets instead of the 4 in your routine/); assert.equal(run([[2, x3(80, 8)]]).sets, 3);
  assert.equal(routineSets(rt([40, 'warmup'], [80], [80], [60]), 'x'), 2); assert.equal(routineSets(rt([null], [null]), 'x'), 2); assert.equal(routineSets(undefined, 'x'), null); assert.equal(routineSets(rt([80]), 'other'), null);
});
