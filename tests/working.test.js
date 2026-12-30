import test from 'node:test';
import assert from 'node:assert/strict';
import { working, jumpAt, change, tired, weightChange, waistChange, weeksOn, mergeBody, readWaist, showWaist, readWeight, showWeight } from '../web/working.js';
import { lifts, decide, lastBreak } from '../web/engine.js';
import { sample, sampleBody } from '../web/sample.js';

const NOW = Date.parse('2027-01-10T12:00:00Z'), at = d => new Date(NOW - d * 864e5).toISOString(), date = d => at(d).slice(0, 10);
// one lift per name, weekly; from and to = kg x reps at the start and in the last weeks
const lift = (title, from, to, last = 2) => ({ id: title, title, sessions: Array.from({ length: 10 }, (_, i) => 9 - i).map(k => ({ date: at(last + k * 7), sets: [1, 2, 3].map(() => ({ weight: k > 4 ? from[0] : to[0], reps: k > 4 ? from[1] : to[1], rpe: null })) })) });
const up = n => lift('up' + n, [80, 8], [90, 8]), flat = n => lift('flat' + n, [80, 8], [80, 8]), down = n => lift('down' + n, [90, 8], [80, 8]);
const D = Array.from({ length: 10 }, (_, k) => at(2 + k * 6)), body = (kg, cm) => [{ date: date(56), kg: kg?.[0], cm: cm?.[0] }, { date: date(3), kg: kg?.[1], cm: cm?.[1] }];
const say = (l, b = []) => working(l, D, b, NOW);

test('stronger: the waist tells muscle from fat', () => {
  const l = [up(1), up(2), flat(1)];
  let v = say(l, body([78, 79], [84, 84.5])); assert.equal(v.answer, 'Yes'); assert.match(v.line, /about 13% stronger, and your waist stayed the same/); assert.match(v.todo, /^Nothing/);
  v = say(l, body([78, 78], [88, 84])); assert.match(v.line, /got smaller/); assert.match(v.why, /body weight alone would not show/);
  v = say(l, body([78, 82], [84, 88])); assert.equal(v.answer, 'Yes, but'); assert.match(v.todo, /on purpose.*eat a little less/);
  v = say(l); assert.equal(v.answer, 'Yes'); assert.match(v.todo, /measure your waist/);
});
test('not stronger', () => {
  const F = [flat(1), flat(2), flat(3)];
  assert.equal(say(F, body([80, 78.5], [90, 86])).answer, 'Yes'); assert.match(say(F, body([80, 74], [90, 86])).todo, /Eat a little more/); assert.match(say(F, body([80, 82], [84, 88])).todo, /Eat a little less/);
  assert.match(say(F).todo, /4 weeks/); assert.match(working(F, Array.from({ length: 30 }, (_, k) => at(2 + k * 3)), [], NOW).todo, /easy week/);
  const W = [down(1), down(2), flat(1)]; assert.match(say(W, body([80, 77])).todo, /Eat a little more/); assert.match(say(W).todo, /sleep, food and rest/);
});
test('never says eat less to someone who is losing weight', () => {
  for (const l of [[up(1), up(2), up(3)], [flat(1), flat(2), flat(3)], [down(1), down(2), down(3)]]) for (const cm of [[84, 90], [84, 84], [90, 84]]) assert.doesNotMatch(say(l, body([80, 77], cm)).todo, /less/);
});
test('too little data, a break and tiredness come first', () => {
  assert.equal(say([up(1), up(2)]).answer, 'Too early to say'); assert.equal(working([], [], [], NOW).answer, 'Too early to say');
  const v = working([up(1), up(2), up(3)], [at(14), at(20)], [], NOW); assert.equal(v.answer, 'Welcome back'); assert.match(v.line, /14 days/);
  const worn = n => ({ ...flat(n), sessions: flat(n).sessions.map((s, i) => ({ ...s, sets: s.sets.map(x => ({ ...x, reps: i > 7 ? 6 : 8 })) })) });
  assert.equal(tired(worn(1), NOW), true); assert.equal(tired(flat(1), NOW), false); assert.equal(say([worn(1), up(1), up(2)]).answer, 'Yes'); assert.notEqual(say([worn(1), worn(2), up(1), up(2), up(3), up(4)]).answer, 'You look tired'); assert.match(say([worn(1), worn(2), up(1)]).todo, /easy week/);
});
test('changes need enough data and enough time', () => {
  assert.equal(change({ ...up(1), sessions: up(1).sessions.slice(-4) }, NOW), null); assert.equal(change(lift('Pull Up (Assisted)', [20, 8], [30, 8]), NOW), null); assert.equal(Math.round(change(up(1), NOW).pct), 13);
  assert.equal(waistChange([{ date: date(10), cm: 80 }, { date: date(1), cm: 90 }], NOW), null); assert.equal(weightChange([{ date: date(1), kg: 80 }], NOW), null); assert.equal(waistChange([{ date: date(300), cm: 80 }, { date: date(1), cm: 90 }], NOW), null);
  const daily = Array.from({ length: 57 }, (_, i) => ({ date: date(57 - i), kg: 80 + (i % 2 ? 1 : -1) })); assert.ok(Math.abs(weightChange(daily, NOW).kg) < 0.5, 'daily ups and downs do not count');
  assert.equal(weeksOn([at(30), at(23), at(20), at(17), at(12), at(8), at(2)]), 3);
});
test('typed numbers win, and units go both ways', () => {
  assert.deepEqual(mergeBody([{ date: '2027-01-02', kg: 80, cm: null }, { date: '2027-01-01', kg: 81, cm: 85 }], [{ date: '2027-01-02', kg: null, cm: 84 }]), [{ date: '2027-01-01', kg: 81, cm: 85 }, { date: '2027-01-02', kg: 80, cm: 84 }]);
  assert.deepEqual(mergeBody([{ date: 'x', kg: 1 }], []), []); for (const x of [30, 33.5, 41]) assert.equal(showWaist(readWaist(x, 'lbs'), 'lbs'), x); for (const x of [150, 172.4]) assert.equal(showWeight(readWeight(x, 'lbs'), 'lbs'), x);
});
test('the example answers Yes', () => { const w = sample(); const v = working(lifts(w, 'kg'), w.map(x => x.start), sampleBody()); assert.equal(v.answer, 'Yes'); assert.equal(v.up, 5); assert.equal(v.lifts.length, 6); assert.ok(v.power.pct > 8 && v.power.pct < 15); assert.match(v.line, /waist stayed the same/); });

// --- back after a break ---
const x3 = (kg, r) => [1, 2, 3].map(() => ({ weight: kg, reps: r, rpe: null }));
const L = rows => ({ id: 'x', title: 'Bench Press', seen: [100], sessions: rows.map(([d, kg, r = 8]) => ({ date: at(d), sets: x3(kg, r) })) });
const go = (rows, extra = []) => { const l = L(rows); return decide(l, { now: NOW, range: [5, 8], step: 2.5, gone: lastBreak([...rows.map(r => at(r[0])), ...extra.map(at)], NOW) }); };
test('a break: lighter by its length, with fewer sets', () => {
  for (const [d, kg, sets] of [[12, 95, 2], [25, 90, 2], [50, 80, 2], [120, 70, 2]]) { const r = go([[d + 7, 100], [d, 100]]); assert.equal(r.verdict, 'back', d + ' days'); assert.equal(r.weight, kg); assert.equal(r.sets, sets); }
  assert.notEqual(go([[14, 100], [7, 100]]).verdict, 'back');
});
test('the way back climbs, then the normal weight returns', () => {
  assert.equal(go([[64, 100], [57, 100], [3, 80]]).weight, 90); const r = go([[64, 100], [57, 100], [9, 80], [3, 90]]); assert.equal(r.verdict, 'add'); assert.equal(r.weight, 100); assert.match(r.reason, /normal 100/);
  assert.equal(go([[64, 100], [57, 100], [12, 80], [9, 90], [3, 100, 7]]).verdict, 'stay');
  assert.notEqual(go([[64, 100], [57, 100], [3, 100, 7]]).verdict, 'back', 'did not go lighter: normal rules'); assert.notEqual(go([[64, 100], [57, 100], [3, 80, 3]]).weight, 90, 'could not do it: no climbing');
});
test('one lift left out while you kept training is no break', () => assert.notEqual(go([[40, 100], [30, 100]], [25, 20, 15, 10, 5, 1]).verdict, 'back'));
test('a long break does not hide your lifts', () => { const l = L([[127, 100], [120, 100]]); assert.equal(decide(l, { now: NOW, newest: NOW - 120 * 864e5 }).old, false); assert.equal(decide(l, { now: NOW, newest: NOW }).old, true); });
test('a sudden jump that stays is another machine, not strength', () => {
  assert.equal(jumpAt([50, 50, 100, 100]), 2); assert.equal(jumpAt([100, 100, 60, 60, 60]), 2); assert.equal(jumpAt([80, 82, 60, 84, 86]), 0, 'one off day is no jump'); assert.equal(jumpAt([60, 66, 72, 78, 85, 92]), 0, 'steady progress is no jump');
  const l = lift('Leg Press', [50, 8], [120, 8]); assert.ok((change(l, NOW)?.pct ?? 0) < 5); assert.deepEqual(working([l, up(1), up(2), up(3)], D, [], NOW).jumped, ['Leg Press']);
});
test('a lifter who gains nothing is rarely told Yes, and real progress is found', async () => {
  const { run } = await import('./sim.js');
  for (const c of [{ t: 0 }, { t: 0, every: 3.5 }, { t: 0, own: 0.05 }]) assert.ok((run(c, 400).Yes || 0) <= 5, JSON.stringify(c));
  assert.ok(run({ t: 4 }, 400).Yes >= 95); assert.ok((run({ t: -3 }, 400).Yes || 0) === 0);
});
