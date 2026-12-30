// The rules. Plain arithmetic on the user's own sets: no AI, no other people's data. Weights are in the user's unit.
export const LB = 2.2046226218;
const DAY = 86400000;
const RANGES = [[3, 5], [5, 8], [6, 10], [8, 12], [10, 15], [15, 20], [20, 30]];
export const LIMITS = { breakDays: 21, staleDays: 60, jump: 0.10, dropBy: 0.10, sessions: 8 };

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

export const STYLES = { heavy: ['Strength', 'heavy, fewer reps'], middle: ['Powerbuilding', 'a mix of both'], light: ['Hypertrophy', 'lighter, more reps'] };
const PROPOSED = { heavy: { big: [3, 6], mid: [5, 8], small: [8, 12] }, middle: { big: [5, 8], mid: [6, 10], small: [10, 15] }, light: { big: [6, 10], mid: [8, 12], small: [12, 20] } };
const KINDS = { big: 'a big lift that works many muscles', small: 'a small lift for one muscle', mid: 'a medium lift' };
/** From the exercise name; anything it does not know counts as medium. */
export function kindOf(title) {
  if (/curl|raise|fly|flye|flies|extension|pushdown|kickback|crunch|calf|abduct|adduct|shrug|pullover|face pull|rear delt|pec deck/i.test(title)) return 'small';
  if (/squat|deadlift|bench press|overhead press|military press|clean|snatch|bent over row|pendlay|hip thrust/i.test(title) && !/dumbbell|machine|cable|smith|split|goblet|single/i.test(title)) return 'big';
  return 'mid';
}
/** A range for this lift: how the user likes to train and the kind of lift set the start; a coarse weight step needs a wider range, as about one rep is lost per 3% of weight. */
export function propose(title, style, weight, step) {
  const kind = kindOf(title), jump = step / weight, lost = Math.round(jump / 0.03);
  let [lo, hi] = PROPOSED[style][kind];
  const why = [`This is ${KINDS[kind]}. For ${STYLES[style][0].toLowerCase()}, ${lo}–${hi} reps is a common place to start.`];
  if (hi - lo < lost) {
    hi = Math.min(lo + lost, 30);
    why.push(`One weight step is ${Math.round(jump * 100)}% here, which costs about ${lost} reps, so the range is wider: up to ${hi}. That way you still land inside it after adding weight.`);
  }
  return { range: [lo, hi], why };
}

const up = (w, step, seen) => seen.find(x => x > w && x <= w + step) ?? round(w + step);
function lighter(w, step) {
  const target = Math.floor((w * (1 - LIMITS.dropBy) - w) / step + 1e-9);     // whole steps down from w, at least one
  return Math.max(round(w + Math.min(-1, target) * step), 0) || w;
}

const list = sets => sets.map(s => s.reps).join(', ');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One lift -> { verdict: add | stay | lighter | unknown, weight, reps, reason, rule, unsure[] }. */
export function decide(lift, { unit = 'kg', range, rangeFrom = 'you', step, style = 'middle', now = Date.now() } = {}) {
  const sessions = lift.sessions.slice(-LIMITS.sessions), last = sessions.at(-1), prev = sessions.at(-2);
  const t = top(last), u = unit;
  const guessedStep = guessStep(lift.sessions);
  const [lo, hi] = range || guessRange(sessions);
  const st = step || guessedStep || (unit === 'lbs' ? 5 : 2.5);
  const days = Math.floor((now - new Date(last.date)) / DAY);
  const out = { id: lift.id, title: lift.title, workout: lift.workout, unit: u, range: [lo, hi], step: st, rangeFrom: range ? rangeFrom : 'sets', stepGuessed: !step, proposal: propose(lift.title, style, t.weight, st), history: sessions.map(s => ({ date: s.date, weight: top(s).weight, reps: top(s).sets.map(x => x.reps) })), days, last: sessions.slice(-4).reverse(), top: t.weight, old: days > LIMITS.staleDays };
  const done = (verdict, weight, reps, reason, rule) => ({ ...out, verdict, weight, reps, reason, rule, unsure: unsure(out, verdict, weight, t, sessions, guessedStep, step) });

  if (/\bassisted\b/i.test(lift.title)) return done('unknown', null, null, 'Not covered: on assisted lifts more weight makes it easier.', 'The rules assume that more weight is harder, so assisted lifts are left out.');
  if (!prev) return done('unknown', null, null, 'Only one session so far. Log it once more and a suggestion appears.', 'At least two sessions are needed, so there is something to compare.');

  const usual = median(sessions.slice(0, -1).map(s => top(s).sets.length));
  const enough = t.sets.length >= Math.min(usual, 3), reached = t.sets.every(s => s.reps >= hi);
  const p = top(prev), missed = x => x.sets[0].reps < lo;
  const gap = Math.floor((new Date(last.date) - new Date(prev.date)) / DAY);
  const w = fmt(t.weight);

  if (missed(t)) {
    const rule = `The first set at your top weight was under ${lo} reps. Once can be a bad day. Twice in a row at the same weight means it is too heavy for now.`;
    if (gap >= LIMITS.breakDays) return done('stay', t.weight, [lo, hi], `Low reps are normal after ${gap} days off. Same weight again.`, rule);
    if (missed(p) && p.weight === t.weight) {
      const x = lighter(t.weight, st);
      return x < t.weight ? done('lighter', x, [lo, hi], `Under ${lo} reps on the first set, twice in a row at ${w} ${u}.`, rule)
        : done('stay', t.weight, [lo, hi], 'Under your range twice, and there is no lighter step to go to.', rule);
    }
    if (t.weight > p.weight * (1 + LIMITS.jump)) return done('stay', t.weight, [lo, hi], `A big jump from ${fmt(p.weight)} ${u}, so fewer reps are normal. Same weight again.`, rule);
    return done('stay', t.weight, [lo, hi], `First set was ${plural(t.sets[0].reps, 'rep')}, under your ${span([lo, hi])}. One off day proves nothing: same weight again.`, rule);
  }
  if (reached && enough) {
    const rule = `When every set at your top weight reaches ${hi} reps, go up one step and start again from ${lo}.`;
    if (days >= LIMITS.breakDays) return done('stay', t.weight, [lo, hi], `You earned more weight, but that was ${days} days ago. Repeat ${w} ${u} first.`, rule + ` After ${LIMITS.breakDays} days or more without the lift, repeat the old weight first.`);
    return done('add', up(t.weight, st, lift.seen), [lo, hi], `Every set at ${w} ${u} reached ${hi} reps (${list(t.sets)}).`, rule);
  }
  if (reached) return done('stay', t.weight, [lo, hi], `${hi} reps reached, but on ${plural(t.sets.length, 'set')} instead of your usual ${usual}.`, `More weight is due when all your usual sets reach ${hi} reps, not just some.`);
  const short = t.sets.filter(s => s.reps < hi).length;
  return done('stay', t.weight, [lo, hi], `You did ${list(t.sets)}. ${short === t.sets.length ? 'Add a rep where you can' : `${plural(short, 'set')} still under ${hi}`}.`, `Stay at the same weight and add reps until every set reaches ${hi}. Then the weight goes up.`);
}

function unsure(o, verdict, weight, t, sessions, guessedStep, step) {
  const n = [];
  if (o.rangeFrom === 'sets' && verdict !== 'unknown') n.push(`Which rep range you aim for. ${span(o.range)} is a guess from your recent sets, until you choose one.`);
  if (!step && verdict !== 'unknown') n.push(guessedStep ? `Which weights your gym has. A step of ${fmt(o.step)} ${o.unit} is a guess from the weights you logged.` : `Which weights your gym has. ${fmt(o.step)} ${o.unit} is just a common step.`);
  if (verdict === 'add' && weight / o.top - 1 > LIMITS.jump) n.push(`How the jump will feel. One step is ${Math.round((weight / o.top - 1) * 100)}% here, which is a lot. Fewer reps at first are normal.`);
  if (t.sets.every(s => s.rpe == null)) n.push('How hard it felt. You logged no RPE on these sets.');
  else if (verdict === 'add' && t.sets.every(s => s.rpe >= 9.5)) n.push('Whether you have more in you. You logged these sets as close to your limit, so take the first new set carefully.');
  if (sessions.length < 4) n.push(`Your trend. There are only ${sessions.length} sessions to look at.`);
  n.push('Your form, sleep, pain, or whether you changed machine or gym. If something hurts, ignore the number.');
  return n;
}
