import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { seal, open } from '../src/worker.js';
import { fakeHevy } from './fake-hevy.js';
import { equal, reverse } from '../web/routine.js';

const O = 'https://app.example';
async function client(t, options) {
  const hevy = await fakeHevy(options); t.after(hevy.close);
  const jar = new Map(), env = { ...hevy.env, ASSETS: { fetch: () => new Response('page') } };
  const call = async (method, path, { origin = O, form, data } = {}) => {
    const headers = { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }; if (method === 'POST' && origin) headers.origin = origin;
    const r = await worker.fetch(new Request(O + path, { method, headers, body: data ? JSON.stringify(data) : form && new URLSearchParams(form) }), env);
    for (const c of r.headers.getSetCookie()) { assert.match(c, /^__Host-.*Path=\/; Secure; HttpOnly; SameSite=Lax/); const [, k, v] = c.match(/^([^=]+)=([^;]*)/); if (/Max-Age=0$/.test(c)) jar.delete(k); else jar.set(k, v); }
    return r;
  };
  const connect = async () => {
    const r = await call('POST', '/connect', { form: { consent: 'yes' } });
    const back = (await fetch(r.headers.get('location'), { redirect: 'manual' })).headers.get('location');
    return call('GET', back.slice(O.length));
  };
  return { hevy, jar, env, call, connect };
}

test('connect, read, disconnect; nothing private passes through', async t => {
  const c = await client(t);
  assert.equal((await c.connect()).headers.get('location'), '/');
  assert.deepEqual(await (await c.call('POST', '/api/session')).json(), { connected: true, unit: 'kg', send: true });
  const text = await (await c.call('GET', '/api/workouts?page=1')).text();
  assert.ok(text.includes('Bench Press')); assert.ok(!/PRIVATE|secret-workout/.test(text));
  const kept = await open(c.env, c.jar.get('__Host-session')); assert.deepEqual(Object.keys(kept).sort(), ['a', 'consent', 'e', 'r']);
  assert.ok(!c.jar.get('__Host-session').includes('access'));
  await c.call('POST', '/api/disconnect'); assert.equal(c.jar.size, 0);
  assert.equal((await (await c.call('POST', '/api/session')).json()).connected, false);
});
test('no consent or a foreign site: no connection starts', async t => {
  const c = await client(t);
  assert.equal((await c.call('POST', '/connect', { form: {} })).headers.get('location'), '/?problem=consent');
  assert.equal((await c.call('POST', '/connect', { form: { consent: 'yes' }, origin: 'https://evil.example' })).headers.get('location'), '/?problem=consent');
  assert.equal((await c.call('POST', '/api/disconnect', { origin: null })).status, 403);
});
test('a wrong state, a declined or a used code does not connect', async t => {
  const c = await client(t);
  await c.call('POST', '/connect', { form: { consent: 'yes' } });
  assert.equal((await c.call('GET', '/oauth/callback?code=x&state=wrong')).headers.get('location'), '/?problem=login');
  assert.equal((await c.call('GET', '/oauth/callback?error=access_denied')).headers.get('location'), '/?problem=declined');
  const r = await c.call('POST', '/connect', { form: { consent: 'yes' } }), state = new URL(r.headers.get('location')).searchParams.get('state');
  assert.equal((await c.call('GET', '/oauth/callback?code=used&state=' + state)).headers.get('location'), '/?problem=login');
  assert.equal(c.jar.has('__Host-session'), false);
});
test('refreshes in time, saves the new single-use token, twice in a row', async t => {
  const c = await client(t); c.hevy.st.expires = 60; await c.connect();
  for (let i = 0; i < 2; i++) { const old = c.jar.get('__Host-session'); assert.equal((await c.call('POST', '/api/session')).status, 200); assert.notEqual(c.jar.get('__Host-session'), old); }
  assert.equal((await c.call('GET', '/api/workouts?page=1')).status, 200);
});
test('a refreshed token is kept even when the profile call fails', async t => {
  const c = await client(t); c.hevy.st.expires = 60; await c.connect(); c.hevy.st.fail['/v1/user/info'] = 500;
  assert.equal((await (await c.call('POST', '/api/session')).json()).unit, 'kg'); delete c.hevy.st.fail['/v1/user/info'];
  assert.equal((await c.call('POST', '/api/session')).status, 200);
});
test('revoked at Hevy: cookie goes, clear answer', async t => {
  const c = await client(t); await c.connect(); c.hevy.st.access.clear();
  const r = await c.call('GET', '/api/workouts?page=1'); assert.equal(r.status, 401); assert.equal(c.jar.has('__Host-session'), false);
});
test('busy or broken Hevy keeps the connection', async t => {
  const c = await client(t); await c.connect();
  for (const [s, e] of [[429, 'busy'], [500, 'hevy']]) { c.hevy.st.fail['/v1/workouts'] = s; assert.equal((await (await c.call('GET', '/api/workouts?page=1')).json()).error, e); }
  assert.ok(c.jar.has('__Host-session'));
  c.hevy.st.expires = 1; await c.connect(); c.hevy.st.fail['/api/token'] = 503; assert.equal((await c.call('POST', '/api/session')).status, 502); assert.ok(c.jar.has('__Host-session'));
});
test('pages: at most eight, odd numbers refused, past the end is empty', async t => {
  const c = await client(t, { count: 120 }); await c.connect();
  assert.equal((await (await c.call('GET', '/api/workouts?page=1')).json()).pages, 8);
  for (const p of ['0', '9', 'x', '1.5', '']) assert.equal((await c.call('GET', '/api/workouts?page=' + p)).status, 400);
  c.hevy.st.fail['/v1/workouts'] = 404; assert.deepEqual(await (await c.call('GET', '/api/workouts?page=2')).json(), { pages: 0, workouts: [] });
});
test('a changed cookie opens nothing', async t => {
  const c = await client(t), s = await seal(c.env, { a: 1 });
  assert.equal(await open(c.env, s.slice(0, -4) + 'AAAA'), null); assert.equal(await open(c.env, 'rubbish'), null); assert.equal(await open({ COOKIE_KEY: 'z'.repeat(40) }, s), null);
});
test('missing key fails closed; privacy page is escaped', async t => {
  const c = await client(t); await c.connect(); delete c.env.COOKIE_KEY;
  const log = console.error; console.error = () => {}; assert.equal((await c.call('POST', '/api/session')).status, 500); console.error = log;
  const p = await (await c.call('GET', '/privacy')).text(); assert.ok(p.includes('Test &#60;Person&#62;')); assert.ok(!p.includes('<Person>'));
});

const BENCH = [1, 2, 3].map(set => ({ id: 'bench', nth: 0, set, from: 80, to: 82.5 }));
async function ready(t, o) {
  const c = await client(t, o); await c.connect();
  c.routine = async () => (await (await c.call('GET', '/api/routines?page=1')).json()).routines.find(r => r.id === 'r-push');
  c.change = (undo, changes, updated_at, more) => c.call('POST', '/api/routine/r-push', { data: { undo, changes, updated_at }, ...more });
  c.bench = () => c.hevy.st.routines[0].exercises[0].sets.map(s => s.weight_kg);
  return c;
}
test('send changes only the weights; undo gives back the same routine', async t => {
  const c = await ready(t), before = structuredClone(c.hevy.st.routines[0]), r = await c.routine();
  assert.ok(!JSON.stringify(r).includes('PRIVATE'));
  const d = await (await c.change(false, BENCH, r.updated_at)).json();
  assert.equal(d.saved, true); assert.equal(d.exact, true); assert.ok(!JSON.stringify(d).includes('PRIVATE'));
  assert.deepEqual(c.bench(), [40, 82.5, 82.5, 82.5]);
  assert.equal((await (await c.change(true, reverse(BENCH))).json()).exact, true);
  assert.ok(equal(before, c.hevy.st.routines[0])); assert.equal(c.hevy.st.routines[0].exercises[1].pinned_notes[0].content, 'PRIVATE note'); assert.equal(c.hevy.st.routines[0].folder_id, 7);
});
test('a routine edited meanwhile is not overwritten; undo leaves edited sets alone', async t => {
  const c = await ready(t), r = await c.routine();
  c.hevy.st.routines[0].updated_at = 'later'; assert.equal((await c.change(false, BENCH, r.updated_at)).status, 409);
  c.hevy.st.routines[0].exercises[0].sets[1].weight_kg = 85; assert.equal((await c.change(false, BENCH, 'later')).status, 409); assert.equal(c.hevy.st.puts, undefined);
  c.hevy.st.routines[0].exercises[0].sets.forEach((s, i) => { s.weight_kg = [40, 90, 82.5, 82.5][i]; });
  assert.equal((await (await c.change(true, reverse(BENCH))).json()).skipped, 1); assert.deepEqual(c.bench(), [40, 90, 80, 80]);
});
test('undo with nothing left to undo writes nothing', async t => {
  const c = await ready(t); assert.equal((await (await c.change(true, reverse(BENCH))).json()).saved, false); assert.equal(c.hevy.st.puts, undefined);
});
test('Hevy refuses, breaks, is unreadable afterwards, or changes more than asked: each is told apart', async t => {
  const c = await ready(t), r = await c.routine(), err = async () => (await (await c.change(false, BENCH, r.updated_at)).json()).error;
  c.hevy.st.failPut = 400; assert.equal(await err(), 'refused'); c.hevy.st.failPut = 500; assert.equal(await err(), 'refused'); c.hevy.st.failPut = 429; assert.equal(await err(), 'busy'); c.hevy.st.failPut = 0;
  c.hevy.st.failReadBack = true; assert.equal(await err(), 'unsure'); c.hevy.st.failReadBack = false;
  const d = await ready(t); d.hevy.st.spoil = true; const x = await (await d.change(false, BENCH, (await d.routine()).updated_at)).json(); assert.equal(x.saved, true); assert.equal(x.exact, false);
});
test('warm-up sets go in and come out again through the server', async t => {
  const c = await ready(t), r = await c.routine(), before = structuredClone(c.hevy.st.routines[0]), add = [{ id: 'ohp', nth: 0, len: 3, sets: [{ kg: 15, reps: 4, weight: 15 }] }];
  const d = await (await c.call('POST', '/api/routine/r-push', { data: { undo: false, changes: [], add, updated_at: r.updated_at } })).json(); assert.equal(d.saved, true); assert.equal(d.exact, true); assert.equal(c.hevy.st.routines[0].exercises[1].sets.length, 4); assert.equal(c.hevy.st.routines[0].exercises[1].sets[0].type, 'warmup');
  assert.equal((await (await c.call('POST', '/api/routine/r-push', { data: { undo: true, changes: [], add } })).json()).exact, true); assert.ok(equal(before, c.hevy.st.routines[0]));
  for (const bad of [[{ ...add[0], sets: [] }], [{ ...add[0], sets: [{ kg: -1, reps: 4 }] }], [{ ...add[0], sets: [{ kg: 5, reps: 0 }] }], [{ ...add[0], id: '../x' }], 'x']) assert.equal((await c.call('POST', '/api/routine/r-push', { data: { undo: false, changes: [], add: bad, updated_at: '' } })).status, 400);
});
test('a rep target goes in and comes out again through the server; bad ranges are refused', async t => {
  const c = await ready(t), r = await c.routine(), before = structuredClone(c.hevy.st.routines[0]), reps = [1, 2, 3].map(set => ({ id: 'bench', nth: 0, set, kind: 'reps', from: { start: 5, end: 8 }, to: { start: 8, end: 12 } }));
  const d = await (await c.change(false, [...BENCH, ...reps], r.updated_at)).json(); assert.equal(d.exact, true); assert.deepEqual(c.bench(), [40, 82.5, 82.5, 82.5]); assert.deepEqual(c.hevy.st.routines[0].exercises[0].sets[1].rep_range, { start: 8, end: 12 }); assert.deepEqual(d.routine.exercises[0].sets[1].rep_range, { start: 8, end: 12 });
  assert.equal((await (await c.change(true, reverse([...BENCH, ...reps]))).json()).exact, true); assert.ok(equal(before, c.hevy.st.routines[0]));
  const puts = c.hevy.st.puts; for (const to of [null, {}, { start: 0, end: 5 }, { start: 9, end: 8 }, { start: 8, end: 1000 }, { start: '8', end: 12 }, 12]) assert.equal((await c.change(false, [{ ...reps[0], to }], '')).status, 400);
  assert.equal((await c.change(false, [{ ...reps[0], kind: 'title' }], '')).status, 400); assert.equal(c.hevy.st.puts, puts);
});
test('muscles of the exercises, and no problem without that permission', async t => {
  const c = await ready(t); assert.deepEqual((await (await c.call('GET', '/api/muscles?page=1')).json()).muscles[0], ['bench', 'chest', ['triceps', 'shoulders']]);
  c.hevy.st.fail['/v1/exercise_templates'] = 403; assert.deepEqual(await (await c.call('GET', '/api/muscles?page=1')).json(), { pages: 0, muscles: [] });
});
test('sending: switched off, foreign site, bad input, missing routine, late token', async t => {
  const c = await ready(t), r = await c.routine();
  assert.equal((await c.change(false, BENCH, r.updated_at, { origin: 'https://evil.example' })).status, 403);
  for (const bad of [[], [{ ...BENCH[0], to: 0 }], [{ ...BENCH[0], to: '90' }], [{ ...BENCH[0], set: -1 }], [{ ...BENCH[0], id: '../x' }], [null]]) assert.equal((await c.change(false, bad, r.updated_at)).status, 400);
  assert.equal((await c.call('POST', '/api/routine/nope', { data: { undo: false, changes: BENCH, updated_at: '' } })).status, 404);
  assert.equal((await c.call('POST', '/api/routine/..%2Fuser', { data: { undo: false, changes: BENCH, updated_at: '' } })).status, 400);
  c.env.SEND = 'off'; assert.equal((await c.change(false, BENCH, r.updated_at)).status, 403); assert.equal((await (await c.call('POST', '/api/session')).json()).send, false); c.env.SEND = 'on';
  c.jar.set('__Host-session', await seal(c.env, { a: 'x', r: 'y', e: 1 })); assert.equal((await (await c.change(false, BENCH, r.updated_at)).json()).error, 'expired'); assert.ok(c.jar.has('__Host-session'));
  assert.equal(c.hevy.st.puts, undefined);
});
test('body measurements: date, weight and waist only; no access is no problem', async t => {
  const c = await client(t); await c.connect(); const d = await (await c.call('GET', '/api/body?page=1')).json();
  assert.equal(d.body.length, 10); assert.deepEqual(Object.keys(d.body[0]), ['date', 'kg', 'cm']); assert.ok(!/PRIVATE|99/.test(JSON.stringify(d.body.map(m => Object.keys(m)))));
  c.hevy.st.fail['/v1/body_measurements'] = 403; assert.deepEqual(await (await c.call('GET', '/api/body?page=1')).json(), { pages: 0, body: [] }); assert.equal((await c.call('GET', '/api/body?page=0')).status, 400); assert.ok(c.jar.has('__Host-session'));
});
test('before the Hevy keys are in, Connect says so instead of sending you to a broken page', async t => {
  const c = await client(t); delete c.env.HEVY_CLIENT_ID; assert.equal((await c.call('POST', '/connect', { form: { consent: 'yes' } })).headers.get('location'), '/?problem=soon'); assert.equal(c.jar.size, 0);
});
