import { lifts, decide, fmt } from './engine.js';
import { sample } from './sample.js';

const $ = id => document.getElementById(id);
const WORDS = { add: 'Add weight', stay: 'Stay', lighter: 'Go lighter', unknown: 'No suggestion' };
const PROBLEMS = {
  consent: 'Please tick the box before connecting.', declined: 'You chose not to connect. Nothing was read.',
  login: 'Connecting did not work. Please try again.', reconnect: 'Your Hevy connection has ended. Please connect again.',
  busy: 'Hevy is getting too many requests right now. Try again in five minutes.', hevy: 'Hevy did not answer properly. Try again in a few minutes.',
  offline: 'No connection. Check your internet and try again.', server: 'Something went wrong here. Try again in a few minutes.',
};
let data = null, demo = false, busy = false;           // workouts stay in memory only

const store = {
  all() { try { return JSON.parse(localStorage.getItem('settings')) || {}; } catch { return {}; } },
  get(id) { return (demo ? store.demo : store.all())[id] || {}; },
  set(id, v) {
    const all = demo ? store.demo : store.all();
    if (v) all[id] = v; else delete all[id];
    if (!demo) try { localStorage.setItem('settings', JSON.stringify(all)); } catch { /* private mode: lasts for this visit only */ }
  },
  demo: {},
};

function el(tag, props = {}, ...kids) {                // text only, never HTML: lift names come from users
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k != null));
  return e;
}
function show(id) { for (const x of ['welcome', 'list', 'why', 'loading']) $(x).hidden = x !== id; $('menu').hidden = !data; $('menu').textContent = demo ? 'Close example' : 'Disconnect'; }
function notice(text) { $('notice').textContent = text || ''; $('notice').hidden = !text; }
const day = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const ago = n => n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
const results = () => data.lifts.map(l => decide(l, { unit: data.unit, ...store.get(l.id) }));

async function call(path, method = 'GET') {
  let r;
  try { r = await fetch(path, { method, cache: 'no-store' }); } catch { throw new Error('offline'); }
  const d = await r.json().catch(() => ({ error: 'server' }));
  if (!r.ok) throw new Error(d.error);
  return d;
}
// One tab at a time: a Hevy refresh token works only once.
const session = () => navigator.locks ? navigator.locks.request('session', () => call('/api/session', 'POST')) : call('/api/session', 'POST');

async function load() {
  show('loading');
  try {
    const s = await session();
    if (!s.connected) return show('welcome');
    const first = await call('/api/workouts?page=1'), rest = [];
    for (let p = 2; p <= first.pages; p++) rest.push(call('/api/workouts?page=' + p));
    const all = [first, ...await Promise.all(rest)].flatMap(x => x.workouts);
    data = { unit: s.unit, lifts: lifts(all, s.unit), count: all.length };
    render();
  } catch (e) {
    show('welcome');
    notice(PROBLEMS[e.message] || PROBLEMS.server);
  }
}

function card(r) {
  const b = el('button', { type: 'button', className: 'lift' },
    el('span', { className: 'name', textContent: r.title }),
    el('span', { className: 'num', textContent: r.weight == null ? '–' : `${fmt(r.weight)} ${r.unit}` }),
    el('span', { className: 'chip ' + r.verdict, textContent: WORDS[r.verdict] }),
    el('span', { className: 'reps', textContent: r.reps ? `${r.reps[0]}–${r.reps[1]} reps` : '' }),
    el('span', { className: 'reason' }, r.reason + ' ', el('span', { className: 'why', textContent: 'Why?' })));
  b.onclick = () => { location.hash = 'lift/' + encodeURIComponent(r.id); };
  return b;
}

function renderList() {
  const box = $('list'), all = results(), fresh = all.filter(r => !r.old), old = all.filter(r => r.old), groups = new Map();
  for (const r of fresh.sort((a, b) => a.days - b.days)) groups.set(r.workout, [...(groups.get(r.workout) || []), r]);
  box.replaceChildren(el('h1', { textContent: 'Your next weights' }));
  if (demo) box.append(el('p', { className: 'lead', textContent: 'This is an example with made-up workouts.' }));
  if (!all.length) box.append(el('p', { className: 'lead', textContent: data.count ? 'No lifts with weights in your last 50 workouts.' : 'There are no workouts in your Hevy account yet. Log two, then come back.' }));
  else if (!fresh.length) box.append(el('p', { className: 'lead', textContent: 'No lifts in the last 60 days.' }));
  for (const [name, rs] of groups) box.append(el('h2', { textContent: `${name} · ${ago(rs[0].days)}` }), ...rs.map(card));
  if (old.length) box.append(el('details', {}, el('summary', { textContent: `Not trained in 60 days (${old.length})` }), ...old.map(card)));
  if (all.length) box.append(el('p', { className: 'small', textContent: `From your last ${data.count} workouts. Bodyweight, timed and cardio exercises are not covered.` }));
  show('list');
}

function renderWhy(id) {
  const lift = data.lifts.find(l => l.id === id);
  if (!lift) { location.hash = ''; return; }
  const r = decide(lift, { unit: data.unit, ...store.get(id) }), box = $('why');
  const input = (name, value) => el('input', { name, value: value ?? '', inputMode: 'decimal', autocomplete: 'off' });
  const lo = input('lo', r.range[0]), hi = input('hi', r.range[1]), step = input('step', fmt(r.step)), error = el('p', { className: 'error', role: 'alert' });
  const form = el('form', { className: 'card', noValidate: true }, el('h2', { textContent: 'Make it fit you' }),
    el('div', { className: 'fields' }, el('label', {}, 'Lowest reps', lo), el('label', {}, 'Highest reps', hi), el('label', {}, `Weight step (${r.unit})`, step)),
    error, el('div', { className: 'row' }, el('button', { textContent: 'Save' }), el('button', { type: 'button', className: 'quiet', textContent: 'Back to the guess', onclick: () => { store.set(id); renderWhy(id); } })));
  form.onsubmit = e => {
    e.preventDefault();
    const [a, b, c] = [lo, hi, step].map(x => Number(x.value.trim().replace(',', '.')));
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > 50 || a >= b) { error.textContent = 'Reps: two whole numbers from 1 to 50, the lowest first.'; return; }
    if (!(c >= 0.25 && c <= 50)) { error.textContent = 'Weight step: a number from 0.25 to 50.'; return; }
    store.set(id, { range: [a, b], step: c });
    renderWhy(id);
    scrollTo(0, 0);
  };
  box.replaceChildren(
    el('p', {}, el('a', { href: '#', textContent: '← All lifts' })),
    el('h1', { textContent: r.title }), el('span', { className: 'chip ' + r.verdict, textContent: WORDS[r.verdict] }),
    el('p', { className: 'hero', textContent: r.weight == null ? 'No number yet' : `${fmt(r.weight)} ${r.unit}` }),
    r.reps && el('p', { className: 'lead', textContent: `${r.reps[0]}–${r.reps[1]} reps per set` }) || '',
    el('h2', { textContent: 'Why' }), el('p', { textContent: r.reason }),
    el('h2', { textContent: 'The rule' }), el('p', { textContent: r.rule }),
    el('h2', { textContent: 'The sets it used' }),
    el('table', {}, el('thead', {}, el('tr', {}, el('th', { textContent: 'Date' }), el('th', { textContent: `${r.unit} × reps` }), el('th', { textContent: 'RPE' }))),
      el('tbody', {}, ...r.last.map(s => el('tr', {}, el('td', { textContent: day(s.date) }), el('td', { textContent: s.sets.map(x => `${fmt(x.weight)} × ${x.reps}`).join(', ') }), el('td', { textContent: s.sets.some(x => x.rpe != null) ? s.sets.map(x => x.rpe ?? '–').join(', ') : '–' }))))),
    el('p', { className: 'small', textContent: 'Warm-up and drop sets are left out.' }),
    el('h2', { textContent: 'What your data can’t tell' }), el('ul', { className: 'unsure' }, ...r.unsure.map(t => el('li', { textContent: t }))),
    ...(r.verdict === 'unknown' ? [] : [form]));
  show('why');
}

function render() {
  if (!data) return;
  const m = location.hash.match(/^#lift\/(.+)$/);
  let id = null;
  try { id = m && decodeURIComponent(m[1]); } catch { /* a broken link shows the list */ }
  if (id) renderWhy(id); else renderList();
}
let listAt = 0;
addEventListener('hashchange', e => {
  const wasLift = new URL(e.oldURL).hash.startsWith('#lift/');
  if (!wasLift) listAt = scrollY;
  render();
  scrollTo(0, location.hash.startsWith('#lift/') ? 0 : listAt);
});

$('demo').onclick = () => { demo = true; store.demo = {}; notice(); const w = sample(); data = { unit: 'kg', lifts: lifts(w, 'kg'), count: w.length }; render(); scrollTo(0, 0); };
$('menu').onclick = async () => {
  if (busy) return;
  if (!demo) {
    if (!confirm('Disconnect and delete your settings from this browser?')) return;
    busy = true;
    try { await call('/api/disconnect', 'POST'); } catch (e) { return notice(PROBLEMS[e.message] || PROBLEMS.server); } finally { busy = false; }
    try { localStorage.removeItem('settings'); } catch { /* nothing was stored */ }
    notice('Disconnected. To end the permission at Hevy too, open your Hevy profile settings, then “Apps and AI plugins”.');
  }
  data = null; demo = false;
  history.replaceState(null, '', '/');
  $('list').replaceChildren(); $('why').replaceChildren();
  show('welcome');
};

const problem = new URLSearchParams(location.search).get('problem');
if (problem) { history.replaceState(null, '', '/'); notice(PROBLEMS[problem] || ''); }
load();
