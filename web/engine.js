// The rules. Plain arithmetic on the user's own sets: no AI, no other people's data. Weights are in the user's unit.
export const LB = 2.2046226218;
const DAY = 86400000;
const RANGES = [[3, 5], [5, 8], [6, 10], [8, 12], [10, 15], [15, 20], [20, 30]];
export const LIMITS = { breakDays: 21, staleDays: 60, retiredDays: 28, jump: 0.10, dropBy: 0.10, maxDrop: 0.25, maxReps: 20, sessions: 8 };

const round = x => Math.round(x * 100) / 100;
export const fmt = x => String(round(x));
export const span = ([a, b]) => a === b ? String(a) : `${a}–${b}`;
const median = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };

/** kg from Hevy -> the unit the user lifts in, undoing the kg rounding of pound plates (61.23 kg -> 135 lbs). */
export function toUnit(kg, unit) {
  if (unit !== 'lbs') return round(kg);
  const lb = kg * LB, half = Math.round(lb * 2) / 2;
  return Math.abs(lb - half) < 0.15 ? half : Math.round(lb * 10) / 10;
}

/** Workouts from Hevy -> one entry per lift, sessions oldest first. */
export function lifts(workouts, unit) {
  const by = new Map();
  for (const w of [...workouts].sort((a, b) => new Date(a.start) - new Date(b.start))) {
    for (const x of w.exercises) {
      const weighted = x.sets.filter(s => s.kg > 0 && s.reps > 0);
      if (!weighted.length) continue;
      if (!by.has(x.id)) by.set(x.id, { id: x.id, sessions: [], seen: new Set() });
      const l = by.get(x.id);
      Object.assign(l, { title: x.title, workout: w.title, routine: w.routine ?? null });
      for (const s of weighted) l.seen.add(toUnit(s.kg, unit));
      const sets = weighted.filter(s => s.type !== 'warmup' && s.type !== 'dropset').map(s => ({ weight: toUnit(s.kg, unit), reps: s.reps, rpe: s.rpe ?? null }));
      if (!sets.length) continue;
      const last = l.sessions.at(-1);
      if (last && last.date === w.start) last.sets.push(...sets);      // same exercise twice in one workout
      else l.sessions.push({ date: w.start, sets });
    }
  }
  return [...by.values()].filter(l => l.sessions.length).map(l => ({ ...l, seen: [...l.seen].sort((a, b) => a - b) }));
}

function top(session) {
  const weight = Math.max(...session.sets.map(s => s.weight));
  return { weight, sets: session.sets.filter(s => s.weight === weight) };
}

/** The smallest usual range that covers what the user normally reaches. */
export function guessRange(sessions) {
  const reps = sessions.slice(-6).flatMap(s => top(s).sets.map(x => x.reps)).sort((a, b) => a - b);
  const high = reps[Math.floor((reps.length - 1) * 0.8)];
  return RANGES.find(r => high <= r[1]) || RANGES.at(-1);
}

/** The most common gap between the user's top weights on this lift; null when there is too little to go on. Warm-ups and lighter sets would mislead. */
export function guessStep(sessions) {
  const tops = [...new Set(sessions.map(s => top(s).weight))].sort((a, b) => a - b), count = new Map();
  for (let i = 1; i < tops.length; i++) { const g = round(tops[i] - tops[i - 1]); if (g >= 0.5) count.set(g, (count.get(g) || 0) + 1); }
  const best = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return best && best[1] >= 2 && best[0] <= tops.at(-1) * 0.2 ? best[0] : null;
}

/** The usual step when the log does not show one: light dumbbells go up in small steps. */
export const commonStep = (weight, unit) => unit === 'lbs' ? (weight < 20 ? 2.5 : 5) : weight < 10 ? 1 : 2.5;

/** A wider range when one weight step costs more reps than the range holds (about one rep per 3% of weight); null when the range already fits, or when it would take more than 20 reps. */
export function propose([lo, hi], weight, step) {
  const jump = step / weight, lost = Math.round(jump / 0.03), top = lo + lost;
  if (top <= hi || top > LIMITS.maxReps) return null;
  return { range: [lo, top], why: `The next weight is ${Math.round(jump * 100)}% heavier here. That usually costs about ${lost} reps, so with ${span([lo, hi])} you would drop under ${lo}. Build up to ${top} reps first, and you stay in your range after adding weight.` };
}

/** Your target and your real reps are far apart: 3 reps or more, and at least a quarter, under the lowest. */
const farUnder = (session, lo) => { const n = session.sets[0].reps; return lo - n >= 3 && n <= lo * 0.75; };
/** The usual range around the reps you really do, with room to add some. */
export const fitRange = reps => RANGES.find(x => x[0] <= reps && x[1] >= reps + 2) || RANGES.find(x => reps <= x[1]) || RANGES.at(-1);

const up = (w, step, seen) => seen.find(x => x > w && x <= w + step) ?? round(w + step);
function lighter(w, step) {
  const target = Math.floor((w * (1 - LIMITS.dropBy) - w) / step + 1e-9);     // whole steps down from w, at least one
  return Math.max(round(w + Math.min(-1, target) * step), 0) || w;
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// After 10 days or more without any training: a share of your normal weight per workout, then back to normal.
const LADDER = [[21, [0.95]], [35, [0.9]], [92, [0.8, 0.9]], [Infinity, [0.7, 0.8, 0.9]]];
const ladder = off => LADDER.find(l => off < l[0])[1];
/** The last break: { off: days, end: date of the first workout after it, or null while it lasts }, or null. */
export function lastBreak(dates, now) {
  const d = [...dates].map(x => +new Date(x)).sort((a, b) => a - b), n = d.length, gap = (a, b) => Math.floor((b - a) / DAY);
  if (!n) return null;
  if (gap(d[n - 1], now) >= 10) return { off: gap(d[n - 1], now), end: null };
  for (let i = n - 1; i > 0; i--) if (gap(d[i - 1], d[i]) >= 10) return { off: gap(d[i - 1], d[i]), end: d[i] };
  return null;
}
/** Where a lift stands on its way back: { off, weight, pct, base, sets, step, of, normal }, or null when it is back to normal or never went lighter. */
function wayBack(lift, gone, st, usual, lo) {
  if (!gone) return null;
  const before = lift.sessions.filter(s => gone.end == null || +new Date(s.date) < gone.end), after = lift.sessions.slice(before.length), steps = ladder(gone.off), k = after.length;
  if (!before.length || k > steps.length) return null;
  const base = top(before.at(-1)).weight;
  if (after.some(s => top(s).weight >= base - 1e-9) || k && top(after.at(-1)).sets[0].reps < lo) return null;
  if (k === steps.length) return { off: gone.off, weight: base, base, normal: true };
  return { off: gone.off, pct: steps[k], base, weight: Math.max(round(base - Math.round(base * (1 - steps[k]) / st) * st), 0) || base, sets: k ? usual : Math.max(1, Math.ceil(gone.off >= 21 ? usual / 2 : usual * 2 / 3 - 1e-9)), step: k + 1, of: steps.length };
}

/** One lift -> { verdict: add | stay | lighter | unknown, weight, reps, reason, rule, unsure[] }. */
export function decide(lift, { unit = 'kg', range, rangeFrom = 'you', sets, step, gone = null, newest = null, planned = null, kept = false, now = Date.now() } = {}) {
  const sessions = lift.sessions.slice(-LIMITS.sessions), last = sessions.at(-1), prev = sessions.at(-2);
  const t = top(last), u = unit;
  const guessedStep = guessStep(lift.sessions);
  const [lo, hi] = range || guessRange(sessions);
  const st = step || guessedStep || commonStep(t.weight, unit);
  const usual = sets || median((prev ? sessions.slice(0, -1) : sessions).map(s => top(s).sets.length));
  const days = Math.floor((now - new Date(last.date)) / DAY);
  const out = { id: lift.id, title: lift.title, workout: lift.workout, unit: u, range: [lo, hi], step: st, sets: usual, setsFrom: sets ? 'routine' : 'sets', rangeFrom: range ? rangeFrom : 'sets', stepGuessed: !step, proposal: propose([lo, hi], t.weight, st), history: sessions.map(s => ({ date: s.date, weight: top(s).weight, reps: top(s).sets.map(x => x.reps) })), days, last: sessions.slice(-4).reverse(), top: t.weight, old: Math.floor(((newest ?? now) - new Date(last.date)) / DAY) > LIMITS.staleDays };
  const done = (verdict, weight, reps, reason, rule) => ({ ...out, verdict, weight, reps, reason, rule, unsure: unsure(out, verdict, weight, t, sessions, guessedStep, step) });

  if (/\bassisted\b/i.test(lift.title)) return done('unknown', null, null, 'Not covered: on assisted lifts more weight makes it easier.', 'The rules assume that more weight is harder, so assisted lifts are left out.');
  if (!prev) return done('unknown', null, null, 'Only one session so far. Log it once more and a suggestion appears.', 'At least two sessions are needed, so there is something to compare.');

  const back = wayBack(lift, gone, st, usual, lo);
  if (back) {
    const rule = 'After 10 days or more without training, start lighter and do fewer sets. Under 3 weeks off: 5% lighter. From 3 weeks: 10%. From 5 weeks: 20%, then 10%. From 13 weeks: 30%, 20%, 10%. After that, your normal weight comes back.';
    if (back.normal) return done('add', back.weight, [lo, hi], `Your lighter start is done. Back to your normal ${fmt(back.base)} ${u}.`, rule);
    out.sets = back.sets; out.setsFrom = 'back';
    return done('back', back.weight, [lo, hi], `${back.off} days off. ${back.of > 1 ? `Step ${back.step} of ${back.of} back to` : 'Next time you are back at'} ${fmt(back.base)} ${u}.`, rule);
  }
  const enough = t.sets.length >= usual, reached = t.sets.every(s => s.reps >= hi);
  const p = top(prev), missed = x => x.sets[0].reps < lo - Math.floor(lo / 10);      // 14 of 15 is not a miss, 4 of 5 is
  const gap = Math.floor((new Date(last.date) - new Date(prev.date)) / DAY);
  const w = fmt(t.weight);

  if (missed(t)) {
    const rule = `The first set at your top weight was under ${lo} reps. Once can be a bad day. Twice in a row at the same weight means it is too heavy for now.`;
    if (gap >= LIMITS.breakDays) return done('stay', t.weight, [lo, hi], `Low reps are normal after ${gap} days off. Same weight again.`, rule);
    // Twice far under a target you set: the target may be wrong, not the weight. Ask, until you say you want to keep it.
    if (range && !kept && farUnder(t, lo) && farUnder(p, lo)) {
      const fit = fitRange(t.sets[0].reps);
      out.ask = { range: fit };
      return done('stay', t.weight, fit, `Your target is ${span([lo, hi])} reps, but you do ${t.sets[0].reps}. Choose the one you want.`, `Twice in a row your first set was far under ${lo} reps. Either the target does not fit you, or the weight is too heavy for it. Only you know which.`);
    }
    if (missed(p) && p.weight === t.weight) {
      const x = lighter(t.weight, st);
      // A guessed range is no target you missed, unless you did reach it before at this weight.
      if (!range && !sessions.slice(0, -2).some(s => top(s).weight >= t.weight && !missed(top(s)))) return done('stay', t.weight, [lo, hi], `New weight for you. Stay at ${w} ${u} and add a rep where you can.`, 'We only guess your rep range, so fewer reps at a new weight do not mean it is too heavy.');
      if (x < t.weight * (1 - LIMITS.maxDrop) - 1e-9) return done('stay', t.weight, [lo, hi], `Under ${lo} reps twice, but the next lighter weight is far too light. Stay at ${w} ${u} and add a rep where you can.`, rule + ' A drop of more than a quarter would be too much.');
      return x < t.weight ? done('lighter', x, [lo, hi], `Under ${lo} reps on the first set, twice in a row at ${w} ${u}.`, rule)
        : done('stay', t.weight, [lo, hi], 'Under your range twice, and there is no lighter step to go to.', rule);
    }
    if (t.weight > p.weight * (1 + LIMITS.jump)) return done('stay', t.weight, [lo, hi], `A big jump from ${fmt(p.weight)} ${u}, so fewer reps are normal. Same weight again.`, rule);
    return done('stay', t.weight, [lo, hi], `First set was ${plural(t.sets[0].reps, 'rep')}, under your ${span([lo, hi])}. One off day proves nothing: same weight again.`, rule);
  }
  if (reached && enough) {
    const rule = `When ${usual > 1 ? `all ${usual} sets at your top weight reach` : 'your set at your top weight reaches'} ${hi} reps, go up one step and start again from ${lo}.`;
    if (days >= LIMITS.breakDays) return done('stay', t.weight, [lo, hi], `You earned more weight, but that was ${days} days ago. Repeat ${w} ${u} first.`, rule + ` After ${LIMITS.breakDays} days or more without the lift, repeat the old weight first.`);
    const next = up(t.weight, st, lift.seen);
    // You already raised it in your routine: your number counts, not our guess of the step. A far bigger one is more likely another machine or a typo.
    if (planned > t.weight && planned <= Math.max(next, t.weight * 1.3)) { out.ready = true; return done('add', planned, [lo, hi], `Every set at ${w} ${u} reached ${hi} reps, and your Hevy routine already has ${fmt(planned)} ${u}.`, rule); }
    return done('add', next, [lo, hi], `Every set at ${w} ${u} reached ${hi} reps.`, rule);
  }
  if (reached) return done('stay', t.weight, [lo, hi], `${hi} reps reached, but on ${plural(t.sets.length, 'set')} instead of ${sets ? `the ${usual} in your routine` : `your usual ${usual}`}.`, `More weight is due when all ${usual} sets reach ${hi} reps, not just some.`);
  const short = t.sets.filter(s => s.reps < hi).length;
  return done('stay', t.weight, [lo, hi], short === t.sets.length ? `No set reached ${hi} reps yet. Add a rep where you can.` : `${plural(short, 'set')} still under ${hi} reps.`, `Stay at the same weight and add reps until every set reaches ${hi}. Then the weight goes up.`);
}

function unsure(o, verdict, weight, t, sessions, guessedStep, step) {
  const n = [];
  if (o.rangeFrom === 'sets' && verdict !== 'unknown') n.push(`Which rep range you aim for. ${span(o.range)} is a guess from your recent sets, until you choose one.`);
  if (!step && verdict !== 'unknown') n.push(guessedStep ? `Which weights your gym has. A step of ${fmt(o.step)} ${o.unit} is a guess from the weights you logged.` : `Which weights your gym has. ${fmt(o.step)} ${o.unit} is just a common step.`);
  if (verdict === 'add' && weight / o.top - 1 > LIMITS.jump) n.push(`How the jump will feel. One step is ${Math.round((weight / o.top - 1) * 100)}% here, which is a lot. Fewer reps at first are normal.`);
  if (verdict === 'back') n.push('How much strength you lost. These steps are a careful guess: if it feels very easy, you can skip ahead.');
  if (t.sets.every(s => s.rpe == null)) n.push('How hard it felt. You logged no RPE on these sets.');
  else if (verdict === 'add' && t.sets.every(s => s.rpe >= 9.5)) n.push('Whether you have more in you. You logged these sets as close to your limit, so take the first new set carefully.');
  if (sessions.length < 4) n.push(`Your trend. There are only ${sessions.length} sessions to look at.`);
  n.push('Your form, sleep, pain, or whether you changed machine or gym. If something hurts, ignore the number.');
  return n;
}

/** Lifts by the routine they were last done in, newest first, and apart from them the lifts of routines you left: last done over 4 weeks before
    your latest workout. Counted from that workout, not from today, so a holiday does not empty the list. keep: routines that must stay in view. */
export function groupLifts(all, keep = () => false) {
  const groups = new Map(), latest = Math.min(...all.map(r => r.days)), old = [];
  for (const r of [...all].sort((a, b) => a.days - b.days)) { const k = r.routine || r.workout; groups.set(k, [...(groups.get(k) || []), r]); }
  for (const [k, rs] of groups) if (!keep(k)) {
    const now = rs[0].days - latest > LIMITS.retiredDays ? [] : rs.filter(r => !r.old);
    old.push(...rs.filter(r => !now.includes(r)));
    if (now.length) groups.set(k, now); else groups.delete(k);
  }
  return { groups, old };
}
