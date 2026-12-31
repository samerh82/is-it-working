import { working, since, weeklySets, mergeBody, bodyUnit, showWaist, showWeight, readWaist, readWeight, RULES } from './working.js';
import { lifts, decide, groupLifts, lastBreak, fmt, span } from './engine.js';
import { sample, sampleRoutines, sampleBody, sampleMuscles, sampleStuck, stuckRoutines } from './sample.js';
import { routineRange, routineSets, routineTop, preview, apply, reverse, joinUndo, warmups } from './routine.js';

const $ = id => document.getElementById(id);
const WORDS = { target: 'Pick one', ready: 'In your routine', add: 'Add weight', stay: 'Stay', lighter: 'Go lighter', unknown: 'No suggestion', back: 'Ease back in' };
const SHORT = { target: 'to pick', ready: 'in your routine', add: 'add weight', stay: 'stay', lighter: 'go lighter', unknown: 'not enough data', back: 'ease back in' };
const PROBLEMS = {
  consent: 'Please tick the box before connecting.', soon: 'Connecting to Hevy is not open yet. Until then, tap “See an example first”.', declined: 'You chose not to connect. Nothing was read.',
  login: 'Connecting did not work. Please try again.', reconnect: 'Your Hevy connection has ended. Please connect again.',
  busy: 'Hevy is getting too many requests right now. Try again in five minutes.', hevy: 'Hevy did not answer properly. Try again in a few minutes.',
  changed: 'This routine changed in Hevy since this page read it. Nothing was sent. Here is the new version: please check it again.',
  missing: 'This routine is no longer in Hevy. Nothing was sent.', refused: 'Hevy did not accept the change. Your routine is as it was.',
  expired: 'This page was open for a long time. Please reload it.', off: 'Sending is switched off for now. Nothing was sent.', bad: 'Something was wrong with that change. Nothing was sent.',
  unsure: 'Hevy did not confirm the change. Look at the routine in Hevy. If something changed, Undo puts the old numbers back.',
  offline: 'No connection. Check your internet and try again.', server: 'Something went wrong here. Try again in a few minutes.',
};
let data = null, demo = false, busy = false;           // workouts stay in memory only

// Four small boxes in this browser: settings per lift, body weight and waist you typed, your answer about your trousers, and the old weights for Undo. The example keeps them in memory.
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
  clear() { for (const k of ['settings', 'undo', 'body', 'feel']) { delete memory[k]; if (!demo) try { localStorage.removeItem(k); } catch { /* nothing was stored */ } } },
};

function el(tag, props = {}, ...kids) {                // text only, never HTML: lift names come from users
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k != null));
  return e;
}
function show(id) { for (const x of ['welcome', 'list', 'working', 'why', 'send', 'loading']) $(x).hidden = x !== id; $('menu').hidden = !data || demo; $('example').hidden = !data || !demo; }
function notice(text) { $('notice').textContent = text || ''; $('notice').hidden = !text; }
const day = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const ago = n => n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
function judge(l) {                                     // your own range first, then the one in your routine, then a guess
  const mine = box.get('settings', l.id) || {}, r = advise(l, mine), first = mine.kept && !mine.options ? advise(l, { ...mine, kept: false }) : r;
  return { ...r, newTarget: mine.kept && mine.options ? mine.range : null, options: mine.options || (first.ask ? [first.ask.range, first.range] : null) };       // two targets to choose from, also after you chose
}
function advise(l, mine) {
  const set = mine.range ? null : rangeInHevy(l);
  return { ...decide(l, { unit: data.unit, ...(set && { range: set, rangeFrom: 'routine' }), sets: setsInHevy(l), planned: routineTop(data.routines.find(r => r.id === l.routine), l.id, data.unit), gone: data.gone, newest: data.newest, ...mine }), routine: l.routine };
}
const chipOf = r => r.ask ? 'target' : r.ready ? 'ready' : r.verdict;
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

/** Hevy does not say which end of the list is newest, so look at both and read up to 80 days from the newer one. Without measurements the app still works. */
async function readBody() {
  try {
    const get = p => call('/api/body?page=' + p), first = await get(1), n = first.pages, newest = x => x.body.map(m => m.date).sort().at(-1) || '';
    if (n < 2) return first.body;
    const last = await get(n), step = newest(last) > newest(first) ? -1 : 1, start = step > 0 ? 1 : n, more = [];
    for (let p = start + step, k = 0; p > 1 && p < n && k < 6; p += step, k++) more.push(get(p));
    return [first, last, ...await Promise.all(more)].flatMap(x => x.body);
  } catch (e) { if (e.message === 'reconnect') throw e; return []; }
}
function fill(all, more) {
  const dates = all.map(w => w.start);
  data = { ...more, sets: more.muscles.size ? weeklySets(all, more.muscles, Date.now()) : null, lifts: lifts(all, more.unit), count: all.length, dates, gone: lastBreak(dates, Date.now()), newest: dates.length ? Math.max(...dates.map(d => +new Date(d))) : null };
}
const typedBody = () => Object.entries(box.all('body')).map(([date, m]) => ({ date, ...m }));
const verdict = () => {
  const body = mergeBody(data.body, typedBody()), feel = box.get('feel', 'trousers'), now = Date.now();
  const v = working(data.lifts, data.dates, body, now, { trousers: feel && now - feel.at < 60 * 864e5 ? feel.is : null, sets: data.sets, muscles: data.muscles });
  return { ...v, body, before: since(data.lifts, data.dates, body, now) };
};

async function load() {
  show('loading');
  try {
    const s = await session();
    if (!s.connected) return show('welcome');
    const extra = pages('muscles').catch(e => { if (e.message === 'reconnect') throw e; return []; });       // without it the app works, only the reason is missing
    const [all, routines, body, muscles] = await Promise.all([pages('workouts'), pages('routines'), readBody(), extra]);
    fill(all, { unit: s.unit, send: s.send, routines, body, muscles: new Map(muscles.map(([id, main, more]) => [id, [main, more]])) });
    render();
  } catch (e) {
    show('welcome');
    notice(PROBLEMS[e.message] || PROBLEMS.server);
  }
}

// A proposal is shown until the user picks a range here, and only when there is a reason for one.
const offered = r => !r.ask && !['unknown', 'back'].includes(r.verdict) && r.rangeFrom !== 'you' && r.proposal != null;

/** What you did, next to what comes next. */
const setsWord = n => `${n} ${n === 1 ? 'set' : 'sets'}`;
function compare(r) {
  const did = r.history.at(-1), all = r.last[0].sets.length, rest = all - did.reps.length;
  const side = (cls, label, weight, sets, reps) => el('span', { className: 'side ' + cls }, el('span', { className: 'label', textContent: label }), el('span', { className: 'num' }, weight == null ? '–' : fmt(weight), weight == null ? null : el('small', { textContent: ' ' + r.unit })), el('span', { className: 'reps', textContent: sets }), el('span', { className: 'reps', textContent: reps }));
  return el('span', { className: 'compare' },
    side('did', 'Last workout', did.weight, setsWord(did.reps.length) + (rest ? ` + ${rest} lighter` : ''), `${did.reps.join(', ')} reps`),
    el('span', { className: 'arrow', textContent: '→', ariaHidden: 'true' }),
    side('next ' + r.verdict, 'Next workout', r.weight, r.reps ? setsWord(r.sets) : 'not enough data', r.reps ? `${span(r.reps)} reps` : ''));
}

// Lifts you unticked, per routine. Kept while the page is open; the list and the send page share them.
const unticked = new Set(), tickKey = (routine, id) => routine + ' ' + id;

/** What a row changes in Hevy: the weight, the reps, or both. */
const now2next = (row, unit) => [row.weight && `${row.from == null ? '' : fmt(row.from) + ' → '}${fmt(row.to)} ${unit}`, row.reps && `${span(row.reps.from)} → ${span(row.reps.to)} reps`].filter(Boolean);
/** "2 weights", or "2 lifts" when reps change too. */
const counted = list => { const what = list.some(x => x.reps) ? 'lift' : 'weight'; return `${list.length} ${what}${list.length === 1 ? '' : 's'}`; };
function card(r, routine, row, onTick) {
  const open = (...kids) => el('button', { type: 'button', className: 'open', onclick: () => { location.hash = 'lift/' + encodeURIComponent(r.id); } }, ...kids);
  const top = [el('span', { className: 'name', textContent: r.title }), el('span', { className: 'chip ' + chipOf(r), textContent: WORDS[chipOf(r)] }), compare(r)];
  const why = [el('span', { className: 'reason' }, r.reason + ' ', el('span', { className: 'why', textContent: 'Why?' })),
    offered(r) ? el('span', { className: 'idea', textContent: `Our idea: ${span(r.proposal.range)} reps instead of ${span(r.range)}, as the next weight is a big step.` }) : null];
  const main = r.options ? [open(...top), targets(r, renderList), open(...why)] : [open(...top, ...why)];
  let foot = null;
  if (row) {
    const k = tickKey(routine.id, r.id), tick = el('input', { type: 'checkbox', checked: !unticked.has(k) });
    tick.onchange = () => { if (tick.checked) unticked.delete(k); else unticked.add(k); onTick(); };
    foot = el('label', { className: 'foot' }, tick, el('span', {}, 'Update my Hevy routine', ...now2next(row, r.unit).map(t => el('b', { textContent: t }))));
  } else if (routine && !r.ready && r.weight != null && routine.exercises.some(x => x.exercise_template_id === r.id)) foot = el('p', { className: 'foot', textContent: `✓ Your Hevy routine already has ${fmt(r.weight)} ${r.unit}${r.newTarget && String(routineRange(routine, r.id)) === String(r.newTarget) ? `, ${span(r.newTarget)} reps` : ''}` });
  return el('div', { className: 'lift', id: 'lift-' + r.id }, ...main, foot);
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
  const count = () => { const on = rows.filter(x => !unticked.has(tickKey(id, x.id))), n = on.length; send.disabled = !n; send.textContent = n ? `Update ${counted(on)} in Hevy…` : 'Nothing ticked'; };
  const warm = routine && !rows.length ? warmups(routine, all, data.unit).length : 0;
  count();
  const sums = ['target', 'add', 'ready', 'stay', 'lighter', 'back', 'unknown'].map(v => [v, rs.filter(r => chipOf(r) === v).length]).filter(x => x[1]).map(([v, n]) => el('span', { className: 'chip ' + v, textContent: `${n} ${SHORT[v]}` }));
  return panel({ id: 'routine-' + id, title: rs[0].workout, when: `Last done ${ago(rs[0].days)} · ${rs.length} ${rs.length === 1 ? 'lift' : 'lifts'}`, extra: el('span', { className: 'sum' }, ...sums), fold: flip(opened, id), cls: 'lifts' },
    ...rs.map(r => card(r, routine, rows.find(x => x.id === r.id), count)),
    rows.length || sent || warm ? el('div', { className: 'end' }, rows.length ? send : warm ? el('button', { type: 'button', className: 'big second', textContent: 'Add warm-up sets…', onclick: go }) : null, sent ? el('button', { type: 'button', className: 'big second', textContent: 'Sent · Undo', onclick: go }) : null) : null);
}

const signed = (x, unit) => x === 0 ? 'Same' : `${x > 0 ? '+' : '−'}${Math.abs(x)} ${unit}`;
const TAIL = { 'Yes': 'your workout is working.', 'Holding': 'your strength is the same.' };      // said after the big word
const TONE = { 'Yes': 'add', 'Yes, but': 'lighter', 'Not really': 'lighter', 'Not now': 'lighter', 'You look tired': 'lighter' };
/** The answer, three facts and the one thing to change. Used on the first screen and on its own page. */
function answer(v) {
  const u = bodyUnit(data.unit), n = v.lifts.length, small = (x, limit) => Math.abs(x) < limit;
  const fact = (label, big, note) => el('span', { className: 'fact' }, el('span', { className: 'label', textContent: label }), el('b', { textContent: big }), el('span', { className: 'note', textContent: note }));
  const kg = v.weight && Math.round((showWeight(v.weight.to, data.unit) - showWeight(v.weight.from, data.unit)) * 10) / 10, cm = v.waist && Math.round((showWaist(v.waist.to, data.unit) - showWaist(v.waist.from, data.unit)) * 10) / 10;
  const weeks = d => `in ${Math.round(d / 7)} weeks`;
  return [el('span', { className: 'verdict ' + (TONE[v.answer] || 'stay') }, ...(TAIL[v.answer] ? [el('b', { textContent: v.answer + ',' }), ' ' + TAIL[v.answer]] : [el('b', { textContent: v.answer })])), el('span', { className: 'line', textContent: v.line }),
    el('span', { className: 'facts' }, fact('Strength', n >= RULES.minLifts ? signed(Math.round(v.power.pct), '%').replace(' %', '%') : '–', n >= RULES.minLifts ? `in ${v.power.weeks} weeks` : 'too early'),
      fact('Weight', v.weight ? signed(kg, u.weight) : '–', v.weight ? weeks(v.weight.days) : 'not enough yet'),
      fact('Waist', v.waist ? small(v.waist.cm, RULES.cm) ? 'Same' : signed(cm, u.waist) : v.feel ? { looser: 'Looser', same: 'Same', tighter: 'Tighter' }[v.feel] : '–', v.waist ? weeks(v.waist.days) : v.feel ? 'your trousers' : 'not enough yet')),
    el('span', { className: 'side next do ' + (TONE[v.answer] || 'stay') }, el('span', { className: 'label', textContent: 'One thing to change' }), el('span', { className: 'todo', textContent: v.todo }))];
}
const FEEL = { looser: 'Looser', same: 'The same', tighter: 'Tighter' };
/** For people without waist numbers: everyone knows how their trousers fit. */
function trousers(v, again) {
  if (v.waist || v.lifts.length < RULES.minLifts) return null;
  const pick = ([id, text]) => el('button', { type: 'button', textContent: text, ariaPressed: String(v.feel === id), onclick: () => { box.set('feel', 'trousers', { is: id, at: Date.now() }); again(); } });
  return el('div', { className: 'trousers' }, el('p', { id: 'trousers', textContent: v.feel ? 'Your trousers, compared with 2 months ago:' : 'No waist numbers yet. Compared with 2 months ago, how do your trousers fit?' }), el('div', { className: 'segment', role: 'group' }, ...Object.entries(FEEL).map(pick)),
    v.feel ? el('p', { className: 'small', textContent: 'A rough sign. Your waist in a number, once a month, is better.' }) : null);
}
const ahead = b => b ? `4 weeks ago: ${b.answer}. Since then: strength ${b.pct ? signed(b.pct, '%').replace(' %', '%') : 'the same'}.` : '';

function workingCard() {
  const v = verdict(), b = el('button', { type: 'button', className: 'ask', onclick: () => { location.hash = 'working'; } }, el('span', { className: 'title', textContent: 'Your answer' }), ...answer(v), v.before ? el('span', { className: 'ago', textContent: ahead(v.before) }) : null, el('span', { className: 'why', textContent: 'Why, and your numbers' }));
  return el('section', { className: 'routine' }, b, trousers(v, renderList));
}

function before(b) {
  const u = bodyUnit(data.unit), parts = [`strength ${b.pct ? signed(b.pct, '%').replace(' %', '%') : 'the same'} (the middle of ${b.n} lifts)`];
  if (b.kg != null) parts.push(`weight ${Math.abs(b.kg) < 0.05 ? 'the same' : signed(showWeight(b.kg, data.unit), u.weight)}`);
  if (b.cm != null) parts.push(`waist ${Math.abs(b.cm) < 0.05 ? 'the same' : signed(showWaist(b.cm, data.unit), u.waist)}`);
  return `Since then: ${parts.join(', ')}. Under ${RULES.real}% for strength and ${showWaist(RULES.cm, data.unit)} ${u.waist} for your waist can be chance. This is worked out from your log, as if you had asked then.`;
}

function renderWorking() {
  if (!data.lifts.length) { location.hash = ''; return; }
  const v = verdict(), page = $('working'), u = bodyUnit(data.unit), today = new Date().toLocaleDateString('sv'), typed = box.all('body');
  const chip = l => el('span', { className: 'chip ' + { up: 'add', steady: 'stay', down: 'lighter' }[l.trend], textContent: l.trend === 'steady' ? 'steady' : `${l.pct > 0 ? '+' : '−'}${Math.abs(l.pct)}%` });
  const left = data.lifts.length - v.lifts.length;
  const field = (name, label, props) => el('label', {}, label, el('input', { name, autocomplete: 'off', ...props }));
  const error = el('p', { className: 'error', role: 'alert' }), form = el('form', { noValidate: true },
    el('div', { className: 'fields' }, field('date', 'Day', { type: 'date', value: today, max: today }), field('weight', `Weight (${u.weight})`, { inputMode: 'decimal' }), field('waist', `Waist (${u.waist})`, { inputMode: 'decimal' })), error, el('div', { className: 'row' }, el('button', { textContent: 'Add' })));
  form.onsubmit = e => {
    e.preventDefault();
    const f = form.elements, num = x => x.value.trim() ? Number(x.value.trim().replace(',', '.')) : null, w = num(f.weight), c = num(f.waist), kg = w == null ? null : readWeight(w, data.unit), cm = c == null ? null : readWaist(c, data.unit);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date.value) || f.date.value > today) { error.textContent = 'Choose a day, today or earlier.'; return; }
    if (kg == null && cm == null) { error.textContent = 'Type your weight, your waist, or both.'; return; }
    if (kg != null && !(kg >= 25 && kg <= 400)) { error.textContent = `This weight does not look right. Type it in ${u.weight}.`; return; }
    if (cm != null && !(cm >= 40 && cm <= 250)) { error.textContent = `This waist does not look right. Type it in ${u.waist}.`; return; }
    const old = typed[f.date.value] || {};
    box.set('body', f.date.value, { kg: kg ?? old.kg ?? null, cm: cm ?? old.cm ?? null });
    renderWorking();
  };
  const rows = v.body.slice(-8).reverse();
  page.replaceChildren(
    el('p', {}, el('a', { href: '#', textContent: '← All lifts' })), el('h1', { textContent: 'Your answer' }),
    el('section', { className: 'routine answer ask' }, ...answer(v), el('p', { textContent: v.why }), trousers(v, renderWorking)),
    ...(v.before ? [panel({ id: 'w-before', title: '4 weeks ago', when: `The answer was: ${v.before.answer}` }, el('p', { textContent: before(v.before) }))] : []),
    panel({ id: 'w-lifts', title: 'Your lifts', when: v.lifts.length ? `${v.up} stronger · ${v.steady} steady · ${v.down} weaker` : 'Too early to compare', fold: flip(unfolded, 'w-lifts') },
      el('div', {}, ...v.lifts.map(l => el('a', { className: 'liftline', href: '#lift/' + encodeURIComponent(l.id) }, el('span', { textContent: l.title }), chip(l)))),
      el('p', { className: 'small', textContent: `The average of your last sessions against as many first ones, up to 90 days back. The answer uses the middle of all your lifts, because one lift alone jumps up and down too much.${v.power.noise ? ` For you, one session is about ${Math.max(1, Math.round(v.power.noise))}% better or worse by chance.` : ''}${left > 0 ? ` ${left} more ${left === 1 ? 'lift has' : 'lifts have'} too few sessions.` : ''}` }),
      v.jumped.length ? el('p', { className: 'small', textContent: `Compared only from a sudden jump on, as that is usually another machine or setting: ${v.jumped.join(', ')}.` }) : ''),
    ...(data.sets ? [panel({ id: 'w-sets', title: 'Your sets per week', when: 'Per muscle, last 4 weeks', fold: flip(unfolded, 'w-sets') },
      el('div', {}, ...Object.entries(data.sets).sort((a, b) => a[1] - b[1]).map(([m, n]) => el('div', { className: 'liftline' }, el('span', { textContent: m[0].toUpperCase() + m.slice(1) }), el('span', { className: 'chip ' + (n >= 6 ? 'add' : n >= 4 ? 'stay' : 'lighter'), textContent: `${fmt(n)}` })))),
      el('p', { className: 'small', textContent: 'Under 4: too little for most people to grow. From about 6: you grow. Around 10 is a good aim, over 20 is hardly worth it. A helping muscle counts half. These numbers come from studies on mostly young people, so take them as a starting point.' }))] : []),
    panel({ id: 'w-body', title: 'Your weight and waist', when: v.body.length ? 'From Hevy, or typed here' : 'Nothing yet', fold: flip(unfolded, 'w-body') },
      rows.length ? el('table', {}, el('thead', {}, el('tr', {}, el('th', { textContent: 'Date' }), el('th', { textContent: u.weight }), el('th', { textContent: `Waist, ${u.waist}` }), el('th', {}))),
        el('tbody', {}, ...rows.map(m => el('tr', {}, el('td', { textContent: day(m.date) }), el('td', { textContent: m.kg ? fmt(showWeight(m.kg, data.unit)) : '–' }), el('td', { textContent: m.cm ? fmt(showWaist(m.cm, data.unit)) : '–' }),
          el('td', {}, typed[m.date] ? el('button', { type: 'button', className: 'quiet', textContent: 'Remove', ariaLabel: `Remove what you typed for ${day(m.date)}`, onclick: () => { box.set('body', m.date, null); renderWorking(); } }) : '')))))
        : el('p', { textContent: 'Log your body weight and waist in Hevy, or type them here. Two waist numbers at least 3 weeks apart are enough.' }),
      el('p', { className: 'small', textContent: 'Measure your waist at your navel, in the morning, relaxed. What you type stays in this browser and is not sent to Hevy.' }), form),
    panel({ id: 'w-rules', title: 'How it decides', when: 'The rules, in order', fold: flip(unfolded, 'w-rules') }, el('ol', { className: 'unsure' }, ...[
      '10 days or more without training: start lighter.', '2 or more of your lifts, and at least 4 in 10, drop a rep twice in a row: take an easy week.', `The middle of your lifts is up by more than chance (at least ${RULES.real}%): it works. Your waist then shows if you gain fat too.`,
      `Waist: ${showWaist(RULES.cm, data.unit)} ${u.waist} or more counts. Weight: ${showWeight(RULES.kg, data.unit)} ${u.weight} or more counts. Less is measuring error.`, `Losing over ${RULES.fastLoss}% of your body weight a week is fast.`, 'If it is not working: did you train less than before? Or does a muscle whose lift does not move get under 5 sets a week?', `Steady for ${RULES.easyWeeks} weeks without a rest: an easy week may help.`].map(t => el('li', { textContent: t })))),
    panel({ id: 'unsure-w', title: 'What your data can’t tell', when: '4 things to keep in mind', fold: flip(unfolded, 'unsure') }, el('ul', { className: 'unsure' }, ...[
      'Exactly how much is muscle and how much is fat. A waist is a sign, not a scan.', 'How much is skill. In the first months on a lift, a good part of the gain is learning the movement.', 'What you eat, how you sleep, an illness or a pregnancy.', 'What you want. If you are gaining or losing weight on purpose, read the answer with that in mind. This is not medical advice.'].map(t => el('li', { textContent: t })))));
  show('working');
}

function renderList() {
  const page = $('list'), all = results(), { groups, old } = groupLifts(all, id => box.get('undo', id));       // a routine with an Undo stays in view
  page.replaceChildren(...(data.lifts.length ? [workingCard()] : []), el('h1', { textContent: 'Your next weights' }));
  if (!all.length) page.append(el('p', { className: 'lead', textContent: data.count ? 'No lifts with weights in your last 80 workouts.' : 'There are no workouts in your Hevy account yet. Log two, then come back.' }));
  else if (!groups.size) page.append(el('p', { className: 'lead', textContent: 'No lifts in the last 60 days.' }));
  if (!opened && groups.size) opened = new Set([groups.keys().next().value]);          // the routine you did last starts open
  for (const [id, rs] of groups) page.append(routineCard(id, rs, all));
  if (old.length) page.append(el('details', {}, el('summary', { textContent: `Older lifts, not in your current routines (${old.length})` }), ...old.map(r => card(r))));
  if (all.length) page.append(el('p', { className: 'small', textContent: `From your last ${data.count} workouts. Bodyweight, timed and cardio exercises are not covered.` }));
  show('list');
}

const FROM = { you: x => `${x} reps, chosen by you.`, routine: x => `${x} reps, from your Hevy routine.`, sets: x => `${x} reps, a guess from your recent sets.` };
/** Redraws without moving the page: what you tapped (`from`) and what takes its place (`to`) stay at the same height on the screen. */
function inPlace(from, draw, to) {
  const top = x => document.getElementById(x)?.getBoundingClientRect().top, was = top(from);
  draw();
  const is = top(to);
  if (was != null && is != null) scrollBy({ top: is - was, behavior: 'instant' });
}
const nextLine = r => r.weight == null ? '' : `Next workout: ${fmt(r.weight)} ${r.unit}, ${span(r.reps)} reps.`;
/** Two targets as two equal buttons that always stay: the chosen one is filled, and a tap on the other one switches. */
function targets(r, draw) {
  const id = 'target-' + r.id, mine = box.get('settings', r.id) || {}, lift = data.lifts.find(l => l.id === r.id), same = (a, b) => !!a && a[0] === b[0] && a[1] === b[1];
  const put = v => { box.set('settings', r.id, v); inPlace(id, draw, id); };
  const button = range => {
    const on = !!mine.kept && same(mine.range, range), w = advise(lift, { ...mine, range, kept: true });
    return el('button', { type: 'button', ariaPressed: String(on), onclick: () => { if (!on) put({ ...(mine.step && { step: mine.step }), range, kept: true, options: r.options }); } },
      el('b', { textContent: `${span(range)} reps` }), el('span', { textContent: `at ${fmt(w.weight)} ${r.unit}` }));
  };
  return el('div', { className: 'targets', id, role: 'group', ariaLabel: `Pick one option for ${r.title}` },
    el('p', { className: 'line', textContent: 'Pick one option' }),
    el('div', { className: 'two' }, ...r.options.map(button)));
}
function offer(lift, r, save, mine) {
  const p = r.proposal, then = decide(lift, { unit: data.unit, ...mine, range: p.range, sets: setsInHevy(lift), gone: data.gone, newest: data.newest });
  return panel({ id: 'offer', title: `Try ${span(p.range)} reps`, when: 'Proposed for you', cls: 'offer' },
    el('p', { textContent: p.why }),
    el('p', { textContent: then.weight === r.weight ? `Your next weight stays ${fmt(r.weight)} ${r.unit}.` : `Your next weight would be ${fmt(then.weight)} ${r.unit} instead of ${fmt(r.weight)} ${r.unit}.` }),
    el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Use it', onclick: () => save({ ...mine, range: p.range }, 'offer') }),
      el('button', { type: 'button', className: 'quiet', textContent: `Keep ${span(r.range)}`, onclick: () => save({ ...mine, range: r.range }, 'offer') })));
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
async function change(routine, changes, undo, add = []) {
  if (demo) {
    const done = apply(routine, changes, !undo, add);
    if (!done) throw new Error('changed');
    return { saved: done.skipped < changes.length + add.length, exact: true, skipped: done.skipped, routine: done.routine };
  }
  if (!(await session()).connected) throw new Error('reconnect');
  return call('/api/routine/' + encodeURIComponent(routine.id), 'POST', { undo, updated_at: routine.updated_at, changes, add });
}
const keep = r => { data.routines = data.routines.map(x => x.id === r.id ? r : x); };

function renderSend(id, message) {
  const routine = data.routines.find(x => x.id === id);
  if (!routine || !data.send) { location.hash = ''; return; }
  const page = $('send'), rows = preview(routine, results(), data.unit), sent = box.get('undo', id), u = data.unit, warm = warmups(routine, results(), u), warmTick = el('input', { type: 'checkbox', id: 'warm' }), sets = warm.reduce((n, w) => n + w.sets.length, 0);
  const go = el('button', { type: 'submit', className: 'big' }), ticks = rows.map(r => el('input', { type: 'checkbox', checked: !unticked.has(tickKey(id, r.id)) }));
  const count = () => { const on = rows.filter((_, i) => ticks[i].checked), n = on.length, w = warmTick.checked ? sets : 0, parts = [n && counted(on), w && `${w} warm-up ${w === 1 ? 'set' : 'sets'}`].filter(Boolean); go.disabled = !parts.length; go.textContent = parts.length ? `Send ${parts.join(' and ')} to Hevy` : 'Nothing ticked'; };
  warmTick.onchange = count;
  ticks.forEach((t, i) => { t.onchange = () => { const k = tickKey(id, rows[i].id); if (t.checked) unticked.delete(k); else unticked.add(k); count(); }; });
  count();
  const did = r => data.lifts.find(l => l.id === r.id).sessions.at(-1), said = x => { const w = Math.max(...x.sets.map(s => s.weight)); return `Last workout: ${fmt(w)} ${u} × ${x.sets.filter(s => s.weight === w).map(s => s.reps).join(', ')}`; };
  const form = el('form', {}, rows.length ? el('p', { className: 'small', textContent: 'Untick a lift to leave it as it is. The numbers show your routine now → after sending.' }) : '', rows.length ? el('div', { className: 'picks' }, ...rows.map((r, i) => el('label', { className: 'pick' }, ticks[i],
    el('span', {}, r.title, el('small', { textContent: said(did(r)) + (r.lighterStay ? ' · your lighter sets stay as they are' : '') })),
    el('span', { className: 'to' }, ...now2next(r, u).map(t => el('b', { textContent: r.from == null && t.endsWith(u) ? 'none → ' + t : t })))))) : '',
  warm.length ? el('div', { className: 'picks' }, el('label', { className: 'pick' }, warmTick, el('span', {}, 'Add warm-up sets', ...warm.map(w => el('small', { textContent: `${w.title}: ${w.sets.map(s => `${fmt(s.weight)} ${u} × ${s.reps}`).join(', ')}` })), el('small', { textContent: 'For your first push, pull and leg lift, if they have none yet. In studies people did about as many reps without, so this is for a good start, not for more progress.' })))) : '',
  el('p', { className: 'small', textContent: `Nothing else changes: your own warm-ups, ${rows.some(r => r.reps) ? 'other reps' : 'reps'}, rest times and notes stay the same. What was there before is kept in this browser, so you can undo.` }), go);
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy) return;
    const changes = rows.filter((_, i) => ticks[i].checked).flatMap(r => r.changes), add = warmTick.checked ? warm : [];
    busy = true; go.disabled = true; go.textContent = 'Sending…';
    const lasting = box.set('undo', id, { at: new Date().toISOString(), title: routine.title, ...joinUndo(sent, changes, Date.now(), add) });      // before sending, so Undo works even if the answer gets lost
    try {
      const done = await change(routine, changes, false, add);
      keep(done.routine);
      busy = false;
      renderSend(id, (done.exact ? `Sent. Hevy now has your ${[changes.some(c => !c.kind) && 'new weights', changes.some(c => c.kind) && 'new reps', add.length && 'warm-up sets'].filter(Boolean).join(' and ')} in ${routine.title}.` : 'Sent, but something else in the routine also looks different now. Check it in Hevy, or press Undo.') + (lasting ? '' : ' This browser does not save data, so Undo works only until you close this page.'));
    } catch (err) { busy = false; await failed(id, err, sent); }
  };
  const undo = sent && el('div', { className: 'card' }, el('h2', { textContent: 'Undo your last send' }), el('p', { textContent: `Sent ${clock(sent.at)}. Undo puts back the weights and reps from before that and takes out the warm-up sets we added, including anything else you sent in the 12 hours before. What you changed yourself since then stays.` }));
  if (undo) undo.append(el('button', { type: 'button', className: 'big second', textContent: 'Undo', onclick: async e => {
    if (busy) return;
    busy = true; e.target.disabled = true; e.target.textContent = 'Putting them back…';
    try {
      const done = await change(routine, reverse(sent.changes), true, sent.add || []);
      if (done.routine) keep(done.routine);
      box.set('undo', id, null);
      busy = false;
      const n = done.skipped, was = `${n} ${n === 1 ? 'set was' : 'sets were'} changed since, so ${n === 1 ? 'it stays' : 'they stay'}.`;
      renderSend(id, !done.saved ? 'Nothing to put back: these sets were already changed in Hevy.' : (done.exact ? 'Undone. Your routine is as it was before.' : 'Your old numbers are back, but something else in the routine looks different. Check it in Hevy.') + (n ? ' ' + was : ''));
    } catch (err) { busy = false; await failed(id, err, sent); }
  } }));
  page.replaceChildren(...[el('p', {}, el('a', { href: '#', textContent: '← All lifts' })), el('h1', { textContent: 'Send to Hevy' }), el('p', { className: 'lead', textContent: `Your routine “${routine.title}”` }),
    message && el('p', { className: 'message', role: 'status', textContent: message }), undo,
    rows.length || warm.length ? form : el('p', { textContent: 'This routine already has your next weights.' })].filter(Boolean));
  show('send');
}
/** Not sent: Undo goes back to what it was. When nobody can say whether it was saved, the new Undo stays. */
async function failed(id, err, before) {
  const code = err.message, text = PROBLEMS[code] || PROBLEMS.server;
  if (!['unsure', 'offline', 'server'].includes(code)) box.set('undo', id, before ?? null);
  if (code === 'reconnect') { data = null; show('welcome'); return notice(text); }
  if (code === 'changed' || code === 'missing' || code === 'unsure') try { data.routines = await pages('routines'); } catch { /* the old list stays; sending checks again anyway */ }
  if (code === 'missing') { history.replaceState(null, '', '/'); renderList(); return notice(text); }
  renderSend(id, ['offline', 'server'].includes(code) ? text + ' If the routine did change in Hevy, Undo puts the old numbers back.' : text);
}

let unfolded = new Set(['unsure']);                    // open cards on the Why page, the same for every lift
/** done: 'saved' = a choice was just made in a box that is now gone, 'fit' = in the form. Says so right there. */
function renderWhy(id, done) {
  const lift = data.lifts.find(l => l.id === id);
  if (!lift) { location.hash = ''; return; }
  const r = judge(lift), page = $('why'), mine = box.get('settings', id) || {};
  const save = (v, from = 'fit') => { box.set('settings', id, v); const to = from === 'fit' ? 'fit' : 'saved'; inPlace(from, () => renderWhy(id, to), to); };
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
    save({ range: [a, b], ...((mine.kept || a !== r.range[0] || b !== r.range[1]) && { kept: true }), ...(mine.step || c !== r.step ? { step: c } : {}) });
  };
  const known = r.verdict !== 'unknown', source = { routine: 'from your Hevy routine', back: 'fewer than usual, as you were away', sets: 'as you usually do' }[r.setsFrom], n = r.last.length;
  page.replaceChildren(...[
    el('p', {}, el('a', { href: '#', textContent: '← All lifts' })), el('h1', { textContent: r.title }),
    el('section', { className: 'routine answer' }, el('span', { className: 'chip ' + chipOf(r), textContent: WORDS[chipOf(r)] }), el('div', { className: 'hero' }, compare(r)), r.options && targets(r, () => renderWhy(id)),
      el('h2', { textContent: 'Why' }), el('p', { textContent: r.reason }), el('h2', { textContent: 'The rule' }), el('p', { textContent: r.rule })),
    done === 'saved' && panel({ id: 'saved', title: '✓ Saved', when: `Your target is ${span(r.range)} reps`, cls: 'offer' }, el('p', { role: 'status', textContent: nextLine(r) }), el('p', {}, el('a', { href: '#', textContent: '← Back to all lifts' }))),
    known && offered(r) && offer(lift, r, save, mine),
    known && panel({ id: 'fit', title: 'Your sets and reps', when: `${setsWord(r.sets)} · ${span(r.range)} reps · step ${fmt(r.step)} ${r.unit}`, fold: flip(unfolded, 'fit') },
      done === 'fit' && el('p', { className: 'message', role: 'status', textContent: `✓ Saved. ${nextLine(r)}` }),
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
  if (location.hash === '#working') { notice(); return renderWorking(); }
  let id = null;
  notice();
  try { id = m && decodeURIComponent(m[2]); } catch { /* a broken link shows the list */ }
  if (!id) renderList(); else if (m[1] === 'send') renderSend(id); else renderWhy(id);
}
let listAt = 0;
addEventListener('hashchange', e => {
  const deep = /^#(lift\/|send\/|working)/;
  if (!deep.test(new URL(e.oldURL).hash)) listAt = scrollY;
  render();
  scrollTo(0, deep.test(location.hash) ? 0 : listAt);
});

$('demo').onclick = () => { example(false); render(); scrollTo(0, 0); };
function leave() {
  if (demo) box.clear();
  data = null; demo = false; opened = null; unfolded = new Set(['unsure']); unticked.clear();
  history.replaceState(null, '', '/');
  for (const x of ['list', 'working', 'why', 'send']) $(x).replaceChildren();
  show('welcome');
  scrollTo(0, 0);
}
let stuck = false;
function example(isStuck) {
  demo = true; stuck = isStuck; opened = null; box.clear(); unticked.clear(); notice();
  fill(stuck ? sampleStuck() : sample(), { unit: 'kg', send: true, routines: stuck ? stuckRoutines() : sampleRoutines(), body: stuck ? [] : sampleBody(), muscles: sampleMuscles() });
  $('who').textContent = stuck ? 'Show someone it works for' : 'Show someone who is stuck';
}
$('who').onclick = () => { example(!stuck); history.replaceState(null, '', '/'); render(); scrollTo(0, 0); };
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

// A page left open keeps old workouts and old rules. Coming back to it after half an hour loads it again, on the same page.
const loadedAt = Date.now();
function wake() { if (document.visibilityState === 'visible' && navigator.onLine && !demo && !busy && Date.now() - loadedAt > 30 * 60e3) location.reload(); }
document.addEventListener('visibilitychange', wake);
addEventListener('pageshow', e => { if (e.persisted) wake(); });
