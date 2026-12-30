import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { seal, open } from '../src/worker.js';
import { fakeHevy } from './fake-hevy.js';

const O = 'https://app.example';
async function client(t, options) {
  const hevy = await fakeHevy(options); t.after(hevy.close);
  const jar = new Map(), env = { ...hevy.env, ASSETS: { fetch: () => new Response('page') } };
  const call = async (method, path, { origin = O, form } = {}) => {
    const headers = { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }; if (method === 'POST' && origin) headers.origin = origin;
    const r = await worker.fetch(new Request(O + path, { method, headers, body: form && new URLSearchParams(form) }), env);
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
  assert.deepEqual(await (await c.call('POST', '/api/session')).json(), { connected: true, unit: 'kg' });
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
test('pages: at most five, odd numbers refused, past the end is empty', async t => {
  const c = await client(t, { count: 80 }); await c.connect();
  assert.equal((await (await c.call('GET', '/api/workouts?page=1')).json()).pages, 5);
  for (const p of ['0', '6', 'x', '1.5', '']) assert.equal((await c.call('GET', '/api/workouts?page=' + p)).status, 400);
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
