import { lifts, decide, fmt, span } from './engine.js';
import { sample, sampleRoutines } from './sample.js';
import { routineRange, routineSets, preview, apply, reverse, joinUndo } from './routine.js';

const $ = id => document.getElementById(id);
const WORDS = { add: 'Add weight', stay: 'Stay', lighter: 'Go lighter', unknown: 'No suggestion' };
const SHORT = { add: 'add weight', stay: 'stay', lighter: 'go lighter', unknown: 'not enough data' };
const PROBLEMS = {
  consent: 'Please tick the box before connecting.', declined: 'You chose not to connect. Nothing was read.',
  login: 'Connecting did not work. Please try again.', reconnect: 'Your Hevy connection has ended. Please connect again.',
  busy: 'Hevy is getting too many requests right now. Try again in five minutes.', hevy: 'Hevy did not answer properly. Try again in a few minutes.',
  changed: 'This routine changed in Hevy since this page read it. Nothing was sent. Here is the new version: please check it again.',
  missing: 'This routine is no longer in Hevy. Nothing was sent.', refused: 'Hevy did not accept the change. Your routine is as it was.',
  expired: 'This page was open for a long time. Please reload it.', off: 'Sending is switched off for now. Nothing was sent.', bad: 'Something was wrong with that change. Nothing was sent.',
  unsure: 'Hevy did not confirm the change. Look at the routine in Hevy. If the weights changed, Undo puts the old ones back.',
  offline: 'No connection. Check your internet and try again.', server: 'Something went wrong here. Try again in a few minutes.',
};
let data = null, demo = false, busy = false;           // workouts stay in memory only

// Two small boxes in this browser: settings per lift, and the old weights for Undo. The example keeps them in memory.
const memory = {};
const box = {
  all(name) { if (demo || memory[name]) return memory[name] ||= {}; try { return JSON.parse(localStorage.getItem(name)) || {}; } catch { return {}; } },
  get: (name, id) => box.all(name)[id],
  set(name, id, v) {                                   // true when it will still be there after closing the page
    const all = box.all(name);
    if (v == null) delete all[id]; else all[id] = v;
    if (demo) return true;
    try { localStorage.setItem(name, JSON.stringify(all)); return true; } catch { memory[name] = all; return false; }
  },
  clear() { for (const k of ['settings', 'undo']) { delete memory[k]; if (!demo) try { localStorage.removeItem(k); } catch { /* nothing was stored */ } } },
};

function el(tag, props = {}, ...kids) {                // text only, never HTML: lift names come from users
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k != null));
  return e;
}
function show(id) { for (const x of ['welcome', 'list', 'why', 'send', 'loading']) $(x).hidden = x !== id; $('menu').hidden = !data || demo; $('example').hidden = !data || !demo; }
function notice(text) { $('notice').textContent = text || ''; $('notice').hidden = !text; }
const day = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const ago = n => n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
function judge(l) {                                     // your own range first, then the one in your routine, then a guess
  const mine = box.get('settings', l.id) || {}, set = mine.range ? null : rangeInHevy(l);
  return { ...decide(l, { unit: data.unit, ...(set && { range: set, rangeFrom: 'routine' }), sets: setsInHevy(l), ...mine }), routine: l.routine };
}
const setsInHevy = l => routineSets(data.routines.find(r => r.id === l.routine), l.id) || undefined;
function rangeInHevy(l) {
  for (const r of [...data.routines].sort((a, b) => (b.id === l.routine) - (a.id === l.routine))) { const x = routineRange(r, l.id); if (x) return x; }
  return null;
}
const results = () => data.lifts.map(judge);

async function call(path, method = 'GET', body) {
  let r;
  try { r = await fetch(path, { method, cache: 'no-store', ...(body && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) }); } catch { throw new Error('offline'); }
  const d = await r.json().catch(() => ({ error: 'server' }));
  if (!r.ok) throw new Error(d.error);
  return d;
}
// One tab at a time: a Hevy refresh token works only once.
const session = () => navigator.locks ? navigator.locks.request('session', () => call('/api/session', 'POST')) : call('/api/session', 'POST');

async function pages(what) {
  const first = await call(`/api/${what}?page=1`), rest = [];
  for (let p = 2; p <= first.pages; p++) rest.push(call(`/api/${what}?page=${p}`));
  return [first, ...await Promise.all(rest)].flatMap(x => x[what]);
}

async function load() {
  show('loading');
  try {
    const s = await session();
    if (!s.connected) return show('welcome');
    const [all, routines] = await Promise.all([pages('workouts'), pages('routines')]);
    data = { unit: s.unit, send: s.send, lifts: lifts(all, s.unit), count: all.length, routines };
    render();
  } catch (e) {
    show('welcome');
    notice(PROBLEMS[e.message] || PROBLEMS.server);
  }
}

// A proposal is shown until the user picks a range here, and only when there is a reason for one.
const offered = r => r.verdict !== 'unknown' && r.rangeFrom !== 'you' && r.proposal != null;

/** What you did, next to what comes next. */
const setsWord = n => `${n} ${n === 1 ? 'set' : 'sets'}`;
function compare(r) {
  const did = r.history.at(-1), all = r.last[0].sets.length, rest = all - did.reps.length;
  const side = (cls, label, weight, sets, reps) => el('span', { className: 'side ' + cls }, el('span', { className: 'label', textContent: label }), el('span', { className: 'num' }, weight == null ? '–' : fmt(weight), weight == null ? null : el('small', { textContent: ' ' + r.unit })), el('span', { className: 'reps', textContent: sets }), el('span', { className: 'reps', textContent: reps }));
  return el('span', { className: 'compare' },
    side('did', 'Last time', did.weight, setsWord(did.reps.length) + (rest ? ` + ${rest} lighter` : ''), `${did.reps.join(', ')} reps`),
    el('span', { className: 'arrow', textContent: '→', ariaHidden: 'true' }),
    side('next ' + r.verdict, 'Next time', r.weight, r.reps ? setsWord(r.sets) : 'not enough data', r.reps ? `${span(r.reps)} reps` : ''));
}

// Lifts you unticked, per routine. Kept while the page is open; the list and the send page share them.
const unticked = new Set(), tickKey = (routine, id) => routine + ' ' + id;

function card(r, routine, row, onTick) {
  const b = el('button', { type: 'button', className: 'open' },
    el('span', { className: 'name', textContent: r.title }),
    el('span', { className: 'chip ' + r.verdict, textContent: WORDS[r.verdict] }),
    compare(r),
    el('span', { className: 'reason' }, r.reason + ' ', el('span', { className: 'why', textContent: 'Why?' })),
    offered(r) ? el('span', { className: 'idea', textContent: `Our idea: ${span(r.proposal.range)} reps instead of ${span(r.range)}, as the next weight is a big step.` }) : null);
  b.onclick = () => { location.hash = 'lift/' + encodeURIComponent(r.id); };
  let foot = null;
  if (row) {
    const k = tickKey(routine.id, r.id), tick = el('input', { type: 'checkbox', checked: !unticked.has(k) });
    tick.onchange = () => { if (tick.checked) unticked.delete(k); else unticked.add(k); onTick(); };
    foot = el('label', { className: 'foot' }, tick, el('span', { textContent: `Send ${fmt(r.weight)} ${r.unit} to Hevy` }));
  } else if (routine && r.weight != null && routine.exercises.some(x => x.exercise_template_id === r.id)) foot = el('p', { className: 'foot', textContent: `✓ Your Hevy routine already has ${fmt(r.weight)} ${r.unit}` });
  return el('div', { className: 'lift' }, b, foot);
}

/** A raised card. With `fold` its top opens and closes it: { on, toggle }. The line under the title says what is inside. */
function panel({ id, title, when, extra, fold, cls = '' }, ...kids) {
  const body = el('div', { id, className: 'body' }, ...kids), inner = [el('span', { className: 'title', textContent: title }), el('span', { className: 'when', textContent: when || '' })];
  if (!fold) return el('section', { className: 'routine ' + cls }, el('h2', { className: 'head' }, ...inner), body);
  const head = el('button', { type: 'button', className: 'head' }, ...inner, el('span', { className: 'turn', ariaHidden: 'true' }), extra);
  const set = on => { head.setAttribute('aria-expanded', on); body.hidden = !on; };
  head.setAttribute('aria-controls', id);
  head.onclick = () => set(fold.toggle());
  set(fold.on);
  return el('section', { className: 'routine ' + cls }, el('h2', {}, head), body);
}
const flip = (set, id) => ({ on: set.has(id), toggle: () => { if (!set.delete(id)) set.add(id); return set.has(id); } });

let opened = null;                                     // which routine cards are open; kept while the page is open
/** One card per routine: tap its top to open or close it. Closed, it still says what is due. */
function routineCard(id, rs, all) {
  const routine = data.send && data.routines.find(x => x.id === id), sent = box.get('undo', id), rows = routine ? preview(routine, all, data.unit) : [];
  const go = () => { location.hash = 'send/' + encodeURIComponent(id); }, send = el('button', { type: 'button', className: 'big', onclick: go });
  const count = () => { const n = rows.filter(x => !unticked.has(tickKey(id, x.id))).length; send.disabled = !n; send.textContent = n ? `Send ${n} to Hevy…` : 'Nothing ticked'; };
  count();
  const sums = ['add', 'stay', 'lighter', 'unknown'].map(v => [v, rs.filter(r => r.verdict === v).length]).filter(x => x[1]).map(([v, n]) => el('span', { className: 'chip ' + v, textContent: `${n} ${SHORT[v]}` }));
  return panel({ id: 'routine-' + id, title: rs[0].workout, when: `Last done ${ago(rs[0].days)} · ${rs.length} ${rs.length === 1 ? 'lift' : 'lifts'}`, extra: el('span', { className: 'sum' }, ...sums), fold: flip(opened, id), cls: 'lifts' },
    ...rs.map(r => card(r, routine, rows.find(x => x.id === r.id), count)),
    rows.length || sent ? el('div', { className: 'end' }, rows.length ? send : null, sent ? el('button', { type: 'button', className: 'big second', textContent: 'Sent · Undo', onclick: go }) : null) : null);
}

function renderList() {
  const page = $('list'), all = results(), fresh = all.filter(r => !r.old), old = all.filter(r => r.old), groups = new Map();
  for (const r of fresh.sort((a, b) => a.days - b.days)) { const k = r.routine || r.workout; groups.set(k, [...(groups.get(k) || []), r]); }
  page.replaceChildren(el('h1', { textContent: 'Your next weights' }));
  if (!all.length) page.append(el('p', { className: 'lead', textContent: data.count ? 'No lifts with weights in your last 50 workouts.' : 'There are no workouts in your Hevy account yet. Log two, then come back.' }));
  else if (!fresh.length) page.append(el('p', { className: 'lead', textContent: 'No lifts in the last 60 days.' }));
  if (!opened && groups.size) opened = new Set([groups.keys().next().value]);          // the routine you did last starts open
  for (const [id, rs] of groups) page.append(routineCard(id, rs, all));
  if (old.length) page.append(el('details', {}, el('summary', { textContent: `Not trained in 60 days (${old.length})` }), ...old.map(r => card(r))));
  if (all.length) page.append(el('p', { className: 'small', textContent: `From your last ${data.count} workouts. Bodyweight, timed and cardio exercises are not covered.` }));
  show('list');
}

const FROM = { you: x => `${x} reps, chosen by you.`, routine: x => `${x} reps, from your Hevy routine.`, sets: x => `${x} reps, a guess from your recent sets.` };
function offer(lift, r, save, mine) {
  const p = r.proposal, then = decide(lift, { unit: data.unit, ...mine, range: p.range, sets: setsInHevy(lift) });
  return panel({ id: 'offer', title: `Try ${span(p.range)} reps`, when: 'Proposed for you', cls: 'offer' },
    el('p', { textContent: p.why }),
    el('p', { textContent: then.weight === r.weight ? `Your next weight stays ${fmt(r.weight)} ${r.unit}.` : `Your next weight would be ${fmt(then.weight)} ${r.unit} instead of ${fmt(r.weight)} ${r.unit}.` }),
    el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Use it', onclick: () => { save({ ...mine, range: p.range }); scrollTo(0, 0); } }),
      el('button', { type: 'button', className: 'quiet', textContent: `Keep ${span(r.range)}`, onclick: () => save({ ...mine, range: r.range }) })));
}

function svg(tag, attrs, ...kids) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}
function chart(r) {
  const h = r.history, W = 352, H = 130, L = 8, R = 344, T = 26, B = 100;
  if (h.length < 2) return [el('p', { className: 'small', textContent: 'A chart appears after two sessions.' })];
  const ws = h.map(x => x.weight), min = Math.min(...ws), max = Math.max(...ws), pad = max === min ? 1 : 0;
  const t0 = new Date(h[0].date), t1 = new Date(h.at(-1).date);
  const x = d => L + 8 + (new Date(d) - t0) / (t1 - t0) * (R - L - 16), y = w => B - (w - min + pad) / (max - min + 2 * pad) * (B - T);
  const text = s => `${day(s.date)}: ${fmt(s.weight)} ${r.unit} × ${s.reps.join(', ')}`, readout = el('p', { className: 'readout', textContent: text(h.at(-1)) });
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'group', 'aria-label': `Top weight per session, from ${fmt(ws[0])} to ${fmt(ws.at(-1))} ${r.unit}` }),
    label = (i, anchor) => { const t = svg('text', { x: x(h[i].date), y: y(ws[i]) - 12, 'text-anchor': anchor }); t.textContent = fmt(ws[i]); return t; },
    when = (i, anchor) => { const t = svg('text', { x: i ? R : L, y: H - 6, 'text-anchor': anchor }); t.textContent = day(h[i].date); return t; };
  root.append(svg('line', { class: 'grid', x1: L, x2: R, y1: B + 10, y2: B + 10 }), svg('polyline', { class: 'line', points: h.map(s => `${x(s.date)},${y(s.weight)}`).join(' ') }));
  h.forEach((s, i) => {
    const g = svg('g', { tabindex: 0, role: 'img', 'aria-label': text(s), ...(i === h.length - 1 && { class: 'on' }) }, svg('circle', { class: 'dot', cx: x(s.date), cy: y(s.weight), r: 5 }), svg('rect', { class: 'hit', x: x(s.date) - 18, y: 0, width: 36, height: H }));
    const on = () => { for (const o of root.querySelectorAll('.on')) o.classList.remove('on'); g.classList.add('on'); readout.textContent = text(s); };
    g.addEventListener('pointerenter', on); g.addEventListener('focus', on); g.addEventListener('click', on);
    root.append(g);
  });
  root.append(label(0, 'start'), label(h.length - 1, 'end'), when(0, 'start'), when(h.length - 1, 'end'));
  return [root, readout, el('p', { className: 'small', textContent: 'Tap a point to see that day.' })];
}

const clock = d => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** Sends to Hevy, or in the example to the made-up routine in memory. */
async function change(routine, changes, undo) {
  if (demo) {
    const done = apply(routine, changes, !undo);
    if (!done) throw new Error('changed');
    return { saved: done.skipped < changes.length, exact: true, skipped: done.skipped, routine: done.routine };
  }
  if (!(await session()).connected) throw new Error('reconnect');
  return call('/api/routine/' + encodeURIComponent(routine.id), 'POST', { undo, updated_at: routine.updated_at, changes });
}
const keep = r => { data.routines = data.routines.map(x => x.id === r.id ? r : x); };

function renderSend(id, message) {
  const routine = data.routines.find(x => x.id === id);
  if (!routine || !data.send) { location.hash = ''; return; }
  const page = $('send'), rows = preview(routine, results(), data.unit), sent = box.get('undo', id), u = data.unit;
  const go = el('button', { type: 'submit', className: 'big' }), ticks = rows.map(r => el('input', { type: 'checkbox', checked: !unticked.has(tickKey(id, r.id)) }));
  const count = () => { const n = ticks.filter(t => t.checked).length; go.disabled = !n; go.textContent = n ? `Send ${n} ${n === 1 ? 'weight' : 'weights'} to Hevy` : 'Nothing ticked'; };
  ticks.forEach((t, i) => { t.onchange = () => { const k = tickKey(id, rows[i].id); if (t.checked) unticked.delete(k); else unticked.add(k); count(); }; });
  count();
  const did = r => data.lifts.find(l => l.id === r.id).sessions.at(-1), said = x => { const w = Math.max(...x.sets.map(s => s.weight)); return `Last time: ${fmt(w)} ${u} × ${x.sets.filter(s => s.weight === w).map(s => s.reps).join(', ')}`; };
  const form = el('form', {}, el('p', { className: 'small', textContent: 'Untick a lift to leave it as it is. The numbers show your routine now → after sending.' }), el('div', { className: 'picks' }, ...rows.map((r, i) => el('label', { className: 'pick' }, ticks[i],
    el('span', {}, r.title, el('small', { textContent: said(did(r)) + (r.lighterStay ? ' · your lighter sets stay as they are' : '') })),
    el('b', { textContent: `${r.from == null ? 'none' : fmt(r.from)} → ${fmt(r.to)} ${u}` })))),
  el('p', { className: 'small', textContent: 'Only these weights change, on your working sets. Warm-ups, reps, rest times and notes stay the same. Your old weights are kept in this browser, so you can undo.' }), go);
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const changes = rows.filter((_, i) => ticks[i].checked).flatMap(r => r.changes);
    busy = true; go.disabled = true; go.textContent = 'Sending…';
    const lasting = box.set('undo', id, { at: new Date().toISOString(), title: routine.title, changes: joinUndo(sent, changes) });      // before sending, so Undo works even if the answer gets lost
    try {
      const done = await change(routine, changes, false);
      keep(done.routine);
      busy = false;
      renderSend(id, (done.exact ? `Sent. Hevy now has your new weights in ${routine.title}.` : 'Sent, but something else in the routine also looks different now. Check it in Hevy, or press Undo.') + (lasting ? '' : ' This browser does not save data, so Undo works only until you close this page.'));
    } catch (err) { busy = false; await failed(id, err, sent); }
  };
  const undo = sent && el('div', { className: 'card' }, el('h2', { textContent: 'Undo your last send' }), el('p', { textContent: `Sent ${clock(sent.at)}. Undo puts back the weights from before that, including anything else you sent in the 12 hours before. A weight you changed yourself since then stays.` }));
  if (undo) undo.append(el('button', { type: 'button', className: 'big second', textContent: 'Undo', onclick: async e => {
    if (busy) return;
    busy = true; e.target.disabled = true; e.target.textContent = 'Putting them back…';
    try {
      const done = await change(routine, reverse(sent.changes), true);
      if (done.routine) keep(done.routine);
      box.set('undo', id, null);
      busy = false;
      const n = done.skipped, was = `${n} ${n === 1 ? 'set was' : 'sets were'} changed since, so ${n === 1 ? 'it stays' : 'they stay'}.`;
      renderSend(id, !done.saved ? 'Nothing to put back: these weights were already changed in Hevy.' : (done.exact ? 'Undone. Your old weights are back.' : 'Your old weights are back, but something else in the routine looks different. Check it in Hevy.') + (n ? ' ' + was : ''));
    } catch (err) { busy = false; await failed(id, err, sent); }
  } }));
  page.replaceChildren(...[el('p', {}, el('a', { href: '#', textContent: '← All lifts' })), el('h1', { textContent: 'Send to Hevy' }), el('p', { className: 'lead', textContent: `Your routine “${routine.title}”` }),
    message && el('p', { className: 'message', role: 'status', textContent: message }), undo,
    rows.length ? form : el('p', { textContent: 'This routine already has your next weights.' })].filter(Boolean));
  show('send');
}
/** Not sent: Undo goes back to what it was. When nobody can say whether it was saved, the new Undo stays. */
async function failed(id, err, before) {
  const code = err.message, text = PROBLEMS[code] || PROBLEMS.server;
  if (!['unsure', 'offline', 'server'].includes(code)) box.set('undo', id, before ?? null);
  if (code === 'reconnect') { data = null; show('welcome'); return notice(text); }
  if (code === 'changed' || code === 'missing' || code === 'unsure') try { data.routines = await pages('routines'); } catch { /* the old list stays; sending checks again anyway */ }
  if (code === 'missing') { history.replaceState(null, '', '/'); renderList(); return notice(text); }
  renderSend(id, ['offline', 'server'].includes(code) ? text + ' If the weights did change in Hevy, Undo puts the old ones back.' : text);
}

let unfolded = new Set(['unsure']);                    // open cards on the Why page, the same for every lift
function renderWhy(id) {
  const lift = data.lifts.find(l => l.id === id);
  if (!lift) { location.hash = ''; return; }
  const r = judge(lift), page = $('why'), mine = box.get('settings', id) || {};
  const save = v => { box.set('settings', id, v); renderWhy(id); };
  const input = (name, value) => el('input', { name, value: value ?? '', inputMode: 'decimal', autocomplete: 'off' });
  const lo = input('lo', r.range[0]), hi = input('hi', r.range[1]), step = input('step', fmt(r.step)), error = el('p', { className: 'error', role: 'alert' });
  const form = el('form', { noValidate: true },
    el('div', { className: 'fields' }, el('label', {}, 'Lowest reps', lo), el('label', {}, 'Highest reps', hi), el('label', {}, `Weight step (${r.unit})`, step)),
    error, el('div', { className: 'row' }, el('button', { textContent: 'Save' }), el('button', { type: 'button', className: 'quiet', textContent: 'Forget my choice', hidden: !mine.range && !mine.step, onclick: () => save(null) })));
  form.onsubmit = e => {
    e.preventDefault();
    const [a, b, c] = [lo, hi, step].map(x => Number(x.value.trim().replace(',', '.')));
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b > 50 || a > b) { error.textContent = 'Reps: two whole numbers from 1 to 50, the lowest first.'; return; }
    if (!(c >= 0.25 && c <= 50)) { error.textContent = 'Weight step: a number from 0.25 to 50.'; return; }
    save({ range: [a, b], ...(mine.step || c !== r.step ? { step: c } : {}) });
    scrollTo(0, 0);
  };
  const known = r.verdict !== 'unknown', source = r.setsFrom === 'routine' ? 'from your Hevy routine' : 'as you usually do', n = r.last.length;
  page.replaceChildren(...[
    el('p', {}, el('a', { href: '#', textContent: '← All lifts' })), el('h1', { textContent: r.title }),
    el('section', { className: 'routine answer' }, el('span', { className: 'chip ' + r.verdict, textContent: WORDS[r.verdict] }), el('div', { className: 'hero' }, compare(r)),
      el('h2', { textContent: 'Why' }), el('p', { textContent: r.reason }), el('h2', { textContent: 'The rule' }), el('p', { textContent: r.rule })),
    known && offered(r) && offer(lift, r, save, mine),
    known && panel({ id: 'fit', title: 'Your sets and reps', when: `${setsWord(r.sets)} · ${span(r.range)} reps · step ${fmt(r.step)} ${r.unit}`, fold: flip(unfolded, 'fit') },
      el('p', { textContent: `${setsWord(r.sets)}, ${source}. The app does not change how many sets you do.` }), el('p', { textContent: FROM[r.rangeFrom](span(r.range)) }), form),
    panel({ id: 'progress', title: 'Your progress', when: `Top weight per session (${r.unit})` }, ...chart(r)),
    panel({ id: 'used', title: 'The sets it used', when: n === 1 ? 'Your last session' : `Your last ${n} sessions`, fold: flip(unfolded, 'used') },
      el('table', {}, el('thead', {}, el('tr', {}, el('th', { textContent: 'Date' }), el('th', { textContent: `${r.unit} × reps` }), el('th', { textContent: 'RPE' }))),
        el('tbody', {}, ...r.last.map(s => el('tr', {}, el('td', { textContent: day(s.date) }), el('td', { textContent: s.sets.map(x => `${fmt(x.weight)} × ${x.reps}`).join(', ') }), el('td', { textContent: s.sets.some(x => x.rpe != null) ? s.sets.map(x => x.rpe ?? '–').join(', ') : '–' }))))),
      el('p', { className: 'small', textContent: 'Warm-up and drop sets are left out.' })),
    panel({ id: 'unsure', title: 'What your data can’t tell', when: r.unsure.length === 1 ? '1 thing to keep in mind' : `${r.unsure.length} things to keep in mind`, fold: flip(unfolded, 'unsure') },
      el('ul', { className: 'unsure' }, ...r.unsure.map(t => el('li', { textContent: t })))),
  ].filter(Boolean));
  show('why');
}

function render() {
  if (!data) return;
  const m = location.hash.match(/^#(lift|send)\/(.+)$/);
  let id = null;
  notice();
  try { id = m && decodeURIComponent(m[2]); } catch { /* a broken link shows the list */ }
  if (!id) renderList(); else if (m[1] === 'send') renderSend(id); else renderWhy(id);
}
let listAt = 0;
addEventListener('hashchange', e => {
  const deep = /^#(lift|send)\//;
  if (!deep.test(new URL(e.oldURL).hash)) listAt = scrollY;
  render();
  scrollTo(0, deep.test(location.hash) ? 0 : listAt);
});

$('demo').onclick = () => { demo = true; box.clear(); unticked.clear(); notice(); const w = sample(); data = { unit: 'kg', send: true, lifts: lifts(w, 'kg'), count: w.length, routines: sampleRoutines() }; render(); scrollTo(0, 0); };
function leave() {
  if (demo) box.clear();
  data = null; demo = false; opened = null; unfolded = new Set(['unsure']); unticked.clear();
  history.replaceState(null, '', '/');
  for (const x of ['list', 'why', 'send']) $(x).replaceChildren();
  show('welcome');
  scrollTo(0, 0);
}
$('exit').onclick = leave;
$('menu').onclick = async () => {
  if (busy) return;
  if (!confirm('Disconnect and delete your settings from this browser?' + (Object.keys(box.all('undo')).length ? ' You will no longer be able to undo weights you sent to Hevy.' : ''))) return;
  busy = true;
  try { await call('/api/disconnect', 'POST'); } catch (e) { return notice(PROBLEMS[e.message] || PROBLEMS.server); } finally { busy = false; }
  box.clear();
  leave();
  notice('Disconnected. To end the permission at Hevy too, open your Hevy profile settings, then “Apps and AI plugins”.');
};

// Light or dark: the phone decides until you press the button. Kept in a small cookie, so the privacy page follows too.
const root = document.documentElement, phone = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : phone.matches;
function paint() {
  const d = isDark(), b = $('theme');
  b.classList.toggle('dark', d);
  b.setAttribute('aria-label', d ? 'Switch to light' : 'Switch to dark');
  document.querySelector('meta[name=theme-color]').content = d ? '#1d222a' : '#e4e8ee';
}
const chosen = document.cookie.match(/(?:^|; )theme=(light|dark)(?:;|$)/);
if (chosen) root.dataset.theme = chosen[1];
$('theme').onclick = () => { root.dataset.theme = isDark() ? 'light' : 'dark'; document.cookie = `theme=${root.dataset.theme}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`; paint(); };
phone.addEventListener('change', paint);
paint();

const problem = new URLSearchParams(location.search).get('problem');
if (problem) { history.replaceState(null, '', '/'); notice(PROBLEMS[problem] || ''); }
load();
