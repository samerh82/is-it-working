import { apply, body, equal } from '../web/routine.js';

// Connects a browser to Hevy. There is no database: the tokens live in an encrypted cookie in the user's own browser.
const SESSION = '__Host-session', STATE = '__Host-state', DAYS = 30, MAX_PAGE = 8;
const enc = new TextEncoder(), dec = new TextDecoder();

const HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'strict-transport-security': 'max-age=31536000',
  'content-security-policy': "default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self' https://hevy.com; base-uri 'none'; frame-ancestors 'none'",
};

const b64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const unb64 = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));

async function key(env) {
  if (!env.COOKIE_KEY || env.COOKIE_KEY.length < 32) throw new Error('COOKIE_KEY is missing or too short');
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(env.COOKIE_KEY)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(env, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const box = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), enc.encode(JSON.stringify(data)));
  return b64(iv) + '.' + b64(new Uint8Array(box));
}
export async function open(env, text) {
  const k = await key(env);
  try {
    const [iv, box] = text.split('.').map(unb64);
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, k, box)));
  } catch { return null; }
}

const cookie = (name, value, age) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
function readCookie(req, name) {
  for (const part of (req.headers.get('cookie') || '').split(/;\s*/)) if (part.startsWith(name + '=')) return part.slice(name.length + 1);
  return '';
}
function reply(body, status = 200, cookies = [], extra = {}) {
  const h = new Headers({ ...HEADERS, ...extra });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(body, { status, headers: h });
}
const json = (data, status, cookies) => reply(JSON.stringify(data), status, cookies, { 'content-type': 'application/json' });
const go = (to, cookies) => reply(null, 303, cookies, { location: to });

async function tokens(env, params) {
  const r = await fetch(env.HEVY_TOKEN_URL || 'https://hevy.com/api/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: env.HEVY_CLIENT_ID, client_secret: env.HEVY_CLIENT_SECRET }),
  });
  if (!r.ok) return { fail: r.status };
  const t = await r.json();
  return { a: t.access_token, r: t.refresh_token, e: Date.now() + (t.expires_in || 3600) * 1000 };   // user id, name and picture are not kept
}
async function sessionCookie(env, s) {
  const c = cookie(SESSION, await seal(env, s), DAYS * 86400);
  if (c.length > 4000) throw new Error('session cookie is too large');
  return c;
}
const api = (env, path, s, method = 'GET', data) => fetch((env.HEVY_API || 'https://api.hevyapp.com') + path, {
  method, headers: { authorization: 'Bearer ' + s.a, ...(data && { 'content-type': 'application/json' }) }, body: data && JSON.stringify(data),
});
const GONE = () => json({ error: 'reconnect' }, 401, [cookie(SESSION, '', 0)]);
const LATE = () => json({ error: 'expired' }, 401);        // the page refreshes through /api/session; the connection itself is fine
const trouble = status => status === 429
  ? json({ error: 'busy' }, 503)
  : json({ error: 'hevy' }, 502);

// Only what the rules need leaves this function: no notes, descriptions, titles of media, or workout ids.
export function slim(w) {
  return {
    title: w.title || 'Workout',
    start: w.start_time,
    routine: w.routine_id || null,
    exercises: (w.exercises || []).map(x => ({
      id: x.exercise_template_id, title: x.title,
      sets: (x.sets || []).map(s => ({ type: s.type, kg: s.weight_kg, reps: s.reps, rpe: s.rpe })),
    })),
  };
}

export const slimRoutine = r => ({
  id: r.id, title: r.title || 'Routine', updated_at: r.updated_at,
  exercises: (r.exercises || []).map(x => ({ exercise_template_id: x.exercise_template_id, title: x.title,
    sets: (x.sets || []).map(s => ({ type: s.type, weight_kg: s.weight_kg ?? null, rep_range: s.rep_range ? { start: s.rep_range.start, end: s.rep_range.end } : null })) })),
});

// Date, body weight and waist only: no pictures, no other measurements.
export const slimBody = m => ({ date: m.date, kg: m.weight_kg ?? null, cm: m.waist ?? null });

const ID = /^[A-Za-z0-9-]{1,64}$/;
const kgOk = x => x === null || typeof x === 'number' && x >= 0 && x <= 1500;
const whole = (x, max) => Number.isInteger(x) && x >= 0 && x <= max;
const rangeOk = x => !!x && whole(x.start, 100) && whole(x.end, 100) && x.start > 0 && x.end >= x.start;
const valueOk = (c, undo) => c.kind === 'reps' ? rangeOk(c.from) && rangeOk(c.to) : c.kind === undefined && kgOk(c.from) && kgOk(c.to) && (undo || c.to > 0);
const plainRange = x => ({ start: x.start, end: x.end });
function readChanges(d) {
  if (!d || typeof d.undo !== 'boolean' || !Array.isArray(d.changes) || d.changes.length > 200) return null;
  const add = d.add ?? [];
  if (!Array.isArray(add) || add.length > 10 || !d.changes.length && !add.length) return null;
  if (!add.every(a => a && ID.test(a.id) && whole(a.nth, 50) && whole(a.len, 100) && Array.isArray(a.sets) && a.sets.length > 0 && a.sets.length <= 3 && a.sets.every(s => s && kgOk(s.kg) && s.kg > 0 && whole(s.reps, 30) && s.reps > 0))) return null;
  const ok = d.changes.every(c => c && ID.test(c.id) && whole(c.nth, 50) && whole(c.set, 100) && valueOk(c, d.undo));
  return ok ? { changes: d.changes.map(({ id, nth, set, kind, from, to }) => kind ? { id, nth, set, kind, from: plainRange(from), to: plainRange(to) } : { id, nth, set, from, to }), add: add.map(({ id, nth, len, sets }) => ({ id, nth, len, sets: sets.map(({ kg, reps }) => ({ kg, reps })) })) } : null;
}

// Read the routine fresh, change only the weights and rep ranges asked for, save, read it back and compare. The page has already kept the old weights for Undo.
async function changeWeights(env, s, id, d, { changes, add }) {
  const path = '/v1/routines/' + id;
  const read = async () => { const r = await api(env, path, s); return r.ok ? { routine: await r.json().then(x => x.routine ?? x) } : { status: r.status }; };
  const now = await read();
  if (now.status === 401) return GONE();
  if (now.status === 404) return json({ error: 'missing' }, 404);
  if (now.status) return trouble(now.status);
  if (!d.undo && now.routine.updated_at !== d.updated_at) return json({ error: 'changed' }, 409);
  const next = apply(now.routine, changes, !d.undo, add);
  if (!next) return json({ error: 'changed' }, 409);
  if (next.skipped === changes.length + add.length) return json({ saved: false, skipped: next.skipped });
  const put = await api(env, path, s, 'PUT', body(next.routine));
  if (put.status === 401) return GONE();
  if (put.status === 429) return trouble(429);
  if (put.status >= 400 && put.status < 500) return json({ error: 'refused' }, 502);
  const after = await read();
  if (after.status) return json({ error: 'unsure' }, 502);
  const good = equal(next.routine, after.routine);
  if (!good && equal(now.routine, after.routine)) return json({ error: 'refused' }, 502);        // Hevy kept the old version
  return json({ saved: true, exact: good, skipped: next.skipped, routine: slimRoutine(after.routine) });
}

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
function privacy(env, theme) {
  const name = esc(env.CONTACT_NAME || 'not set'), mail = esc(env.CONTACT_EMAIL || 'not set');
  return `<!doctype html><html lang="en"${/^(light|dark)$/.test(theme) ? ` data-theme="${theme}"` : ''}><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Privacy · Is My Workout Working?</title>
<link rel="icon" href="/icon.svg"><link rel="stylesheet" href="/style.css"><main class="text"><p><a href="/">← Is My Workout Working?</a></p><h1>Privacy</h1>
<p>Is My Workout Working? is an independent companion app. Hevy does not make, run or endorse it.</p>
<h2>Who is responsible</h2><p>${name}, <a href="mailto:${mail}">${mail}</a>. Write to this address for any question or request about your data.</p>
<h2>What it reads, and why</h2><p>With your permission it reads five things from Hevy, only to tell you whether your training works and what to lift next:</p>
<ul><li>your 80 most recent workouts: workout names, dates, exercises, weights, reps and RPE;</li><li>your routines: their names, exercises, weights and rep ranges;</li><li>the exercise list: which muscles each exercise trains;</li><li>your body measurements: the date, body weight and waist, and nothing else;</li><li>your profile, from which it uses only your weight unit (kg or lbs).</li></ul>
<p>Hevy also sends your notes, photo links, other body measurements and profile details with these. They are dropped straight away and never reach the page.</p>
<h2>What it changes</h2><p>Nothing, unless you press Send. Then it saves the weights, a new rep target if you picked one, and the warm-up sets if you tick them, in the routine you chose. Hevy only takes a whole routine at once, so the rest of that routine, notes included, passes through the server and goes back unchanged. Undo puts the old weights and rep targets back.</p>
<h2>Legal basis</h2><p>Your explicit consent, which you give before connecting. Training data, body weight and waist can say something about your health, so the app asks for it separately. You can withdraw it at any time by disconnecting.</p>
<h2>Where it is kept</h2><ul><li><b>Workouts and body measurements:</b> not stored. They pass through the server to your browser and are gone when you close the page.</li>
<li><b>Your Hevy connection:</b> in one encrypted cookie in your browser. It ends after ${DAYS} days without a visit.</li>
<li><b>Your settings, any body weight, waist or answer about your trousers you give, and the old weights and rep targets for Undo:</b> in your browser only.</li>
<li><b>Light or dark:</b> if you press that button, your choice is kept in a small cookie for a year.</li></ul>
<p>There is no database, no tracking, no advertising and no AI. Nothing is sold, shared, or combined with other people's data.</p>
<h2>Who else is involved</h2><p>Cloudflare runs the server and handles each request, including your IP address, on servers that may be outside your country. Hevy holds your account.</p>
<h2>Disconnect and delete</h2><p>Press Disconnect in the app: the cookie, your settings, what you typed in and the old weights for Undo are deleted at once. To also end the permission at Hevy, open your Hevy profile settings, then “Apps and AI plugins”.</p>
<h2>Your rights</h2><p>You can ask to see, correct, delete, restrict or move your data, and you can complain to your data protection authority. As nothing about you is stored on the server, there is normally nothing there to send or delete.</p>
<h2>Age</h2><p>For people aged 16 or over.</p></main></html>`;
}

async function route(req, env) {
  const url = new URL(req.url), at = `${req.method} ${url.pathname}`;
  const back = url.origin + '/oauth/callback';
  const sameSite = req.headers.get('origin') === url.origin;

  if (at === 'POST /connect') {
    const form = await req.formData();
    if (!sameSite || form.get('consent') !== 'yes') return go('/?problem=consent');
    if (!env.HEVY_CLIENT_ID || !env.HEVY_CLIENT_SECRET || !env.COOKIE_KEY) return go('/?problem=soon');
    const state = b64(crypto.getRandomValues(new Uint8Array(24)));
    const to = new URL(env.HEVY_AUTHORIZE_URL || 'https://hevy.com/oauth/authorize');
    to.search = new URLSearchParams({ client_id: env.HEVY_CLIENT_ID, redirect_uri: back, response_type: 'code', state });
    return go(to.href, [cookie(STATE, state, 900)]);
  }
  if (at === 'GET /oauth/callback') {
    const clear = cookie(STATE, '', 0), want = readCookie(req, STATE);
    if (url.searchParams.get('error')) return go('/?problem=declined', [clear]);
    if (!want || url.searchParams.get('state') !== want || !url.searchParams.get('code')) return go('/?problem=login', [clear]);
    const s = await tokens(env, { grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: back });
    if (s.fail) return go('/?problem=login', [clear]);
    return go('/', [clear, await sessionCookie(env, { ...s, consent: new Date().toISOString() })]);
  }
  if (at === 'POST /api/disconnect') {
    if (!sameSite) return json({ error: 'origin' }, 403);
    return json({ ok: true }, 200, [cookie(SESSION, '', 0)]);
  }
  // The only place that refreshes: a Hevy refresh token works once, so the page calls this first and on its own.
  if (at === 'POST /api/session') {
    if (!sameSite) return json({ error: 'origin' }, 403);
    const raw = readCookie(req, SESSION);
    if (!raw) return json({ connected: false });
    let s = await open(env, raw);
    if (!s) return GONE();
    if (s.e < Date.now() + 5 * 60e3) {
      const t = await tokens(env, { grant_type: 'refresh_token', refresh_token: s.r });
      if (t.fail) return t.fail === 429 || t.fail >= 500 ? trouble(t.fail) : GONE();
      s = { ...s, ...t };
    }
    const save = [await sessionCookie(env, s)];
    const r = await api(env, '/v1/user/info', s);
    if (r.status === 401) return GONE();
    // Units are a nicety: any other failure still keeps the new tokens and falls back to kg.
    const unit = r.ok && (await r.json()).data?.weight_unit === 'lbs' ? 'lbs' : 'kg';
    return json({ connected: true, unit, send: env.SEND === 'on' }, 200, save);
  }
  if (at === 'GET /api/workouts') {
    const n = Number(url.searchParams.get('page'));
    if (!Number.isInteger(n) || n < 1 || n > MAX_PAGE) return json({ error: 'page' }, 400);
    const s = await open(env, readCookie(req, SESSION));
    if (!s) return GONE();
    if (s.e < Date.now()) return LATE();
    const r = await api(env, `/v1/workouts?page=${n}&pageSize=10`, s);
    if (r.status === 401) return GONE();
    if (r.status === 404) return json({ pages: 0, workouts: [] });       // a page past the end
    if (!r.ok) return trouble(r.status);
    const d = await r.json();
    return json({ pages: Math.min(d.page_count || 0, MAX_PAGE), workouts: (d.workouts || []).map(slim) });
  }
  if (at === 'GET /api/routines') {
    const n = Number(url.searchParams.get('page'));
    if (!Number.isInteger(n) || n < 1 || n > MAX_PAGE) return json({ error: 'page' }, 400);
    const s = await open(env, readCookie(req, SESSION));
    if (!s) return GONE();
    if (s.e < Date.now()) return LATE();
    const r = await api(env, `/v1/routines?page=${n}&pageSize=10`, s);
    if (r.status === 401) return GONE();
    if (r.status === 404) return json({ pages: 0, routines: [] });
    if (!r.ok) return trouble(r.status);
    const d = await r.json();
    return json({ pages: Math.min(d.page_count || 0, MAX_PAGE), routines: (d.routines || []).map(slimRoutine) });
  }
  if (at === 'GET /api/muscles') {
    const n = Number(url.searchParams.get('page'));
    if (!Number.isInteger(n) || n < 1 || n > MAX_PAGE) return json({ error: 'page' }, 400);
    const s = await open(env, readCookie(req, SESSION));
    if (!s) return GONE();
    if (s.e < Date.now()) return LATE();
    const r = await api(env, `/v1/exercise_templates?page=${n}&pageSize=100`, s);
    if (r.status === 404 || r.status === 403) return json({ pages: 0, muscles: [] });
    if (r.status === 401) return GONE();
    if (!r.ok) return trouble(r.status);
    const d = await r.json();
    return json({ pages: Math.min(d.page_count || 0, MAX_PAGE), muscles: (d.exercise_templates || []).map(x => [x.id, x.primary_muscle_group || 'other', x.secondary_muscle_groups || []]) });
  }
  if (at === 'GET /api/body') {
    const n = Number(url.searchParams.get('page'));
    if (!Number.isInteger(n) || n < 1 || n > 1000) return json({ error: 'page' }, 400);
    const s = await open(env, readCookie(req, SESSION));
    if (!s) return GONE();
    if (s.e < Date.now()) return LATE();
    const r = await api(env, `/v1/body_measurements?page=${n}&pageSize=10`, s);
    if (r.status === 404 || r.status === 403) return json({ pages: 0, body: [] });       // no measurements, or not allowed: the app works without
    if (r.status === 401) return GONE();
    if (!r.ok) return trouble(r.status);
    const d = await r.json();
    return json({ pages: d.page_count || 0, body: (d.body_measurements || []).map(slimBody) });
  }
  if (req.method === 'POST' && url.pathname.startsWith('/api/routine/')) {
    if (!sameSite) return json({ error: 'origin' }, 403);
    if (env.SEND !== 'on') return json({ error: 'off' }, 403);
    const id = url.pathname.slice('/api/routine/'.length), d = await req.json().catch(() => null), changes = readChanges(d);
    if (!ID.test(id) || !changes) return json({ error: 'bad' }, 400);
    const s = await open(env, readCookie(req, SESSION));
    if (!s) return GONE();
    return s.e < Date.now() ? LATE() : changeWeights(env, s, id, d, changes);
  }
  if (at === 'GET /privacy') return reply(privacy(env, readCookie(req, 'theme')), 200, [], { 'content-type': 'text/html; charset=utf-8' });
  return env.ASSETS.fetch(req);
}

export default {
  async fetch(req, env) {
    try { return await route(req, env); }
    catch (e) { console.error('error', new URL(req.url).pathname, e.message); return json({ error: 'server' }, 500); }
  },
};
