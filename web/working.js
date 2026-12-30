// "Is it working?": lifts, body weight and waist side by side, one plain answer and one thing to change. Plain arithmetic, no AI.
import { LB, plural } from './engine.js';

const DAY = 86400000;
export const RULES = { real: 3.5, oneLift: 5, lookBack: 90, recent: 30, minSessions: 6, minLifts: 3, kg: 0.8, cm: 2, weightDays: 60, waistDays: 100, apart: 21, fastLoss: 0.5, tiredLifts: 2, tiredShare: 0.4, easyWeeks: 8, restDays: 7 };
const R = RULES;
const e1rm = s => s.weight * (1 + s.reps / 30);
const days = (a, b) => (new Date(b) - new Date(a)) / DAY;

/** Where a lift suddenly changed by 30% or more and stayed there (2 sessions on each side): another machine or setting, not strength. 0 = nowhere. */
export function jumpAt(best) {
  for (let i = best.length - 2; i >= 2; i--) {
    const before = [best[i - 2], best[i - 1]], after = [best[i], best[i + 1]];
    if (Math.min(...after) > Math.max(...before) * 1.3 || Math.max(...after) < Math.min(...before) * 0.7) return i;
  }
  return 0;
}
const average = a => a.reduce((x, y) => x + y, 0) / a.length;
const middle = a => { const l = [...a].sort((x, y) => x - y), h = l.length >> 1; return l.length % 2 ? l[h] : (l[h - 1] + l[h]) / 2; };
const spread = a => { const m = average(a); return a.reduce((x, y) => x + (y - m) ** 2, 0); };
/** How much stronger one lift got: the average of its last sessions against the average of as many first sessions, 90 days back at most. null = too early.
    Averages of equal size on purpose: the best of many days against the best of a few would show progress that is not there. */
export function change(lift, now) {
  if (/\bassisted\b/i.test(lift.title)) return null;
  const seen = lift.sessions.filter(s => days(s.date, now) <= R.lookBack).map(s => ({ date: s.date, best: Math.max(0, ...s.sets.filter(x => x.reps <= 15).map(e1rm)) })).filter(s => s.best);
  const all = seen.slice(jumpAt(seen.map(s => s.best))), n = Math.min(6, Math.max(3, Math.floor(all.length / 3))), first = all.slice(0, n), last = all.slice(-n);
  if (all.length < R.minSessions || days(all.at(-1).date, now) > R.recent || days(first.at(-1).date, last[0].date) < 7) return null;
  const a = first.map(s => s.best), b = last.map(s => s.best), pct = (average(b) / average(a) - 1) * 100;
  return { id: lift.id, title: lift.title, pct, n, since: all[0].date, weeks: days(first[n >> 1].date, last[n >> 1].date) / 7, off: (spread(a) / average(a) ** 2 + spread(b) / average(b) ** 2) * 1e4, free: 2 * n - 2 };
}
/** All lifts together: the middle change, and how much of a change can be chance. That margin comes from the lifter's own ups and downs. */
export function strength(lifts, now) {
  const list = lifts.map(l => change(l, now)).filter(Boolean).sort((a, b) => b.pct - a.pct);
  if (!list.length) return { list, pct: null, margin: null, weeks: null };
  const noise = Math.sqrt(list.reduce((a, l) => a + l.off, 0) / list.reduce((a, l) => a + l.free, 0));       // one session, in %
  for (const l of list) { const m = Math.max(R.oneLift, 1.65 * noise * Math.sqrt(2 / l.n)); l.trend = l.pct >= m ? 'up' : l.pct <= -m ? 'down' : 'steady'; l.pct = Math.round(l.pct); }
  const n = middle(list.map(l => l.n)), one = noise * Math.sqrt(2 / n);
  return { list, pct: middle(list.map(l => l.pct)), margin: Math.max(R.real, 1.65 * one * Math.sqrt(1.57 / list.length + 0.15)), noise, weeks: Math.round(middle(list.map(l => l.weeks))) };       // 0.15: a good or bad day moves all lifts at once
}

/** Down: the last 2 sessions gave about a rep per set less than the ones before, at the same weight. */
export function tired(lift, now) {
  const last = lift.sessions.at(-1), top = s => Math.max(...s.sets.map(x => x.weight));
  if (days(last.date, now) > 14) return false;
  const same = [];
  for (const s of [...lift.sessions].reverse()) {
    if (top(s) !== top(last) || same.length && days(s.date, same.at(-1).date) >= 14) break;
    same.push({ date: s.date, reps: s.sets.filter(x => x.weight === top(s)).map(x => x.reps) });
  }
  if (same.length < 3) return false;
  const n = Math.min(...same.map(s => s.reps.length)), mean = s => s.reps.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const before = same.slice(2).map(mean), base = before.reduce((a, b) => a + b, 0) / before.length;
  return mean(same[0]) <= base - 1 + 1e-9 && mean(same[1]) <= base - 1 + 1e-9;
}

/** Hevy's measurements and the typed ones: one per day, oldest first; a typed number wins. */
export function mergeBody(hevy, typed) {
  const by = new Map();
  for (const m of [...hevy, ...typed]) if (/^\d{4}-\d{2}-\d{2}$/.test(m.date)) { const o = by.get(m.date) || { date: m.date, kg: null, cm: null }; by.set(m.date, { date: m.date, kg: m.kg > 0 ? m.kg : o.kg, cm: m.cm > 0 ? m.cm : o.cm }); }
  return [...by.values()].sort((a, b) => a.date < b.date ? -1 : 1);
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
/** Body weight: mean of the first week against the mean of the last week, in the last 60 days. One day says little. */
export function weightChange(body, now) {
  const l = body.filter(m => m.kg && days(m.date, now) >= -1 && days(m.date, now) <= R.weightDays);
  if (l.length < 2 || days(l[0].date, l.at(-1).date) < R.apart) return null;
  const a = mean(l.filter(m => days(l[0].date, m.date) < 7).map(m => m.kg)), b = mean(l.filter(m => days(m.date, l.at(-1).date) < 7).map(m => m.kg));
  return { from: a, to: b, kg: b - a, days: Math.round(days(l[0].date, l.at(-1).date)), pctWeek: (b / a - 1) * 100 / (days(l[0].date, l.at(-1).date) / 7) };
}
export function waistChange(body, now) {
  const l = body.filter(m => m.cm && days(m.date, now) >= -1 && days(m.date, now) <= R.waistDays);
  if (l.length < 2 || days(l[0].date, l.at(-1).date) < R.apart) return null;
  return { from: l[0].cm, to: l.at(-1).cm, cm: l.at(-1).cm - l[0].cm, days: Math.round(days(l[0].date, l.at(-1).date)) };
}

/** Full weeks of training since the last 7 days or more without a workout. */
export function weeksOn(dates) {
  const d = [...dates].sort((a, b) => new Date(a) - new Date(b)); let start = d[0];
  for (let i = 1; i < d.length; i++) if (days(d[i - 1], d[i]) >= R.restDays) start = d[i];
  return d.length ? Math.floor(days(start, d.at(-1)) / 7) : 0;
}

// ---- why it is not working ----
const GROUP = { lats: 'back', upper_back: 'back', chest: 'chest', shoulders: 'shoulders', biceps: 'biceps', triceps: 'triceps', quadriceps: 'front thighs', hamstrings: 'hamstrings', glutes: 'glutes', calves: 'calves', abdominals: 'abs' };
export const MUSCLES = [...new Set(Object.values(GROUP))];
/** Working sets a week per muscle over the last 4 weeks: a full set for the main muscle, half a set for a helper. muscles: exercise id -> [main, helpers]. */
export function weeklySets(workouts, muscles, now) {
  const sum = Object.fromEntries(MUSCLES.map(m => [m, 0])), first = Math.min(...workouts.map(w => +new Date(w.start))), weeks = Math.min(4, Math.max(1, (now - first) / DAY / 7));
  for (const w of workouts) if (days(w.start, now) <= 28) for (const x of w.exercises) {
    const m = muscles.get(x.id), n = x.sets.filter(s => (s.type === 'normal' || s.type === 'failure') && s.reps > 0).length, part = {};
    if (!m || !n) continue;
    for (const h of m[1]) if (GROUP[h]) part[GROUP[h]] = 0.5;
    if (GROUP[m[0]]) part[GROUP[m[0]]] = 1;
    for (const [g, p] of Object.entries(part)) sum[g] += p * n / weeks;
  }
  return Object.fromEntries(Object.entries(sum).map(([k, x]) => [k, Math.round(x * 2) / 2]));
}
/** Workouts a week: the last 4 weeks against the 8 weeks before. null = too short a history. */
export function rhythm(dates, now) {
  const ago = dates.map(d => days(d, now)), count = (a, b) => ago.filter(x => x >= a && x < b).length, span = Math.min(84, Math.max(0, ...ago));
  return span < 56 ? null : { now: count(0, 28) / 4, before: count(28, span + 0.01) / ((span - 28) / 7) };
}
const short = x => String(Math.round(x * 2) / 2);
/** The most likely reason in the log, or null: fewer workouts than before, or too few sets for a muscle whose lift does not move. */
function reason(list, dates, sets, muscles, now) {
  const r = rhythm(dates, now);
  if (r && r.now <= r.before * 0.7 && r.before - r.now >= 0.7) return { line: `You trained ${short(r.now)} times a week lately, before that ${short(r.before)}.`, todo: `Get back to ${Math.max(2, Math.round(r.before))} workouts a week.`, why: 'Your lifts changed when your rhythm did. Nothing else in your log changed as much.' };
  if (!sets) return null;
  const low = [...new Set(list.filter(l => l.trend !== 'up').map(l => GROUP[muscles.get(l.id)?.[0]]).filter(Boolean))].filter(m => sets[m] > 0 && sets[m] < 5).sort((a, b) => sets[a] - sets[b])[0];
  if (!low) return null;
  const many = /s$/.test(low) && !['biceps', 'triceps'].includes(low);
  return { line: `Your ${low} ${many ? 'get' : 'gets'} only ${plural(sets[low], 'set')} a week.`, todo: `Make it 6 sets a week for your ${low}.`, why: `${sets[low] < 4 ? 'Under 4 hard sets a week is too little for most people to grow.' : 'About 4 sets a week mostly keeps what you have.'} From about 6 you grow, and around 10 is a good aim. ${low[0].toUpperCase() + low.slice(1)} is the muscle with the fewest sets among your lifts that do not move.` };
}

/** 4 weeks ago against now, worked out from the log itself: nothing needs to be remembered. */
export function since(lifts, dates, body, now, back = 28) {
  const then = now - back * DAY, past = lifts.map(l => ({ ...l, sessions: l.sessions.filter(s => +new Date(s.date) <= then) })).filter(l => l.sessions.length), old = working(past, dates.filter(d => +new Date(d) <= then), body.filter(m => +new Date(m.date) <= then), then);
  const best = s => Math.max(0, ...s.sets.filter(x => x.reps <= 15).map(e1rm)), moved = lifts.filter(l => !/\bassisted\b/i.test(l.title)).map(l => {
    const all = l.sessions.map(s => ({ date: s.date, best: best(s) })).filter(s => s.best), a = all.filter(s => +new Date(s.date) <= then).slice(-3), b = all.filter(s => +new Date(s.date) > then).slice(-3);
    if (a.length < 2 || b.length < 2 || days(a[0].date, then) > 42 || jumpAt([...a, ...b].map(s => s.best))) return null;
    return (average(b.map(s => s.best)) / average(a.map(s => s.best)) - 1) * 100;
  }).filter(x => x != null);
  if (moved.length < R.minLifts || old.answer === 'Too early to say') return null;
  const at = (key, a, b) => body.filter(m => m[key] && +new Date(m.date) > a && +new Date(m.date) <= b).map(m => m[key]), kgA = at('kg', then - 14 * DAY, then), kgB = at('kg', now - 14 * DAY, now + DAY), cmA = at('cm', then - 45 * DAY, then), cmB = at('cm', then, now + DAY);
  return { answer: old.answer, pct: Math.round(middle(moved)), n: moved.length, kg: kgA.length && kgB.length ? average(kgB) - average(kgA) : null, cm: cmA.length && cmB.length ? cmB.at(-1) - cmA.at(-1) : null };
}

/** { answer, line, todo, why, lifts, up, down, steady, weight, waist, tired, weeks } */
export function working(lifts, dates, body, now = Date.now(), { trousers = null, sets = null, muscles = new Map() } = {}) {
  const jumped = lifts.filter(l => jumpAt(l.sessions.filter(s => days(s.date, now) <= R.lookBack).map(s => Math.max(0, ...s.sets.filter(x => x.reps <= 15).map(e1rm))).filter(Boolean))).map(l => l.title);
  const power = strength(lifts, now), list = power.list, n = list.length;
  const count = t => list.filter(l => l.trend === t).length, up = count('up'), down = count('down');
  const better = power.pct >= power.margin, worse = power.pct <= -power.margin, weight = weightChange(body, now), waist = waistChange(body, now), recent = lifts.filter(l => l.sessions.length >= 3 && days(l.sessions.at(-1).date, now) <= 14).length, worn = lifts.filter(l => tired(l, now)).map(l => l.title), weeks = weeksOn(dates);
  const off = dates.length ? Math.floor(days(dates.reduce((a, b) => new Date(a) > new Date(b) ? a : b), now)) : 0;
  const lost = weight != null && weight.kg <= -R.kg, feel = waist == null ? trousers : null, fat = (feel === 'tighter' || waist != null && waist.cm >= R.cm) && !lost, slim = feel === 'looser' || waist != null && waist.cm <= -R.cm, fast = lost && weight.pctWeek <= -R.fastLoss;
  const out = (answer, line, todo, why) => ({ answer, line, todo, why, lifts: list, power, up, down, steady: n - up - down, weight, waist, tired: worn, weeks, off, jumped, feel, sets });
  const grew = feel ? 'your trousers got tighter' : 'your waist grew', body3 = { slim: feel ? 'your trousers got looser' : 'your waist got smaller', same: feel ? 'your trousers fit the same' : 'your waist stayed the same' };
  const easy = 'Take an easy week: the same weights, half the sets.', eatMore = 'Eat a little more, or lose weight more slowly.';

  if (off >= 10) return out('Welcome back', `Your last workout was ${off} days ago.`, 'Start lighter. The weights below already do.', 'A short break costs little strength. Hard sets straight away are what makes you sore, so the first workouts are lighter and shorter.');
  if (worn.length >= Math.max(R.tiredLifts, recent * R.tiredShare)) return out('You look tired', `${worn.length} of ${recent} lifts dropped a rep or more, twice in a row.`, easy, 'One lift that drops can be anything. Several at the same time usually means you need rest, not lighter weights for good.');
  if (n < R.minLifts) return out('Too early to say', `${n ? `Only ${plural(n, 'lift')} can` : 'No lift can'} be compared yet.`, 'Keep logging. It takes about 6 workouts per lift.', 'A few workouts are mostly good and bad days. A trend needs more.');
  const pct = Math.abs(Math.round(power.pct));
  if (better) {
    const l = `You are about ${pct}% stronger`;
    if (fat) return out('Yes, but', `${l}, and ${grew} too.`, 'Fine if you are gaining on purpose. If not, eat a little less.', 'Stronger lifts say you are building muscle. A growing waist says part of the new weight is fat.');
    if (waist == null && !feel) return out('Yes', `${l}.`, 'Keep going, and measure your waist once a month.', 'Stronger lifts are a good sign. Your waist would show whether you are also gaining fat: if it stays the same, it is mostly muscle.');
    return out('Yes', `${l}, and ${slim ? body3.slim : body3.same}.`, 'Nothing. Keep going.', slim ? 'Stronger with a smaller waist: you are gaining strength while losing fat. Your body weight alone would not show this.' : 'Stronger with the same waist is the best everyday sign of muscle, whatever your body weight does.');
  }
  const cause = lost ? null : reason(list, dates, sets, muscles, now);
  if (worse && cause) return out('Not now', `You are about ${pct}% weaker. ${cause.line}`, cause.todo, cause.why);
  if (worse) return lost ? out('Not now', `You are about ${pct}% weaker, and you lost weight.`, eatMore, 'Losing weight and strength together often means you lose muscle too.')
    : out('Not now', `You are about ${pct}% weaker.`, 'Look at your sleep, food and rest first.', 'When most lifts go down, the cause is rarely one exercise.');
  const hold = `Your lifts hold steady (${power.pct > 0 ? '+' : power.pct < 0 ? '−' : ''}${pct}%; under ${Math.round(power.margin)}% can be chance)`;
  if (fast) return out('Holding', 'Your lifts hold while you lose weight, but quickly.', eatMore, `You lose about ${Math.abs(weight.pctWeek).toFixed(1)}% of your body weight a week. Slower makes it easier to keep your muscle.`);
  if (lost || slim) return out('Yes', `Your lifts hold while ${slim ? feel ? 'your trousers get looser' : 'your waist gets smaller' : 'you lose weight'}.`, 'Nothing. Keep going.', 'Keeping your strength while losing fat is what you want: it means you keep your muscle.');
  if (fat) return out('Not really', `${hold}, but ${grew}.`, 'Eat a little less, or it is mostly fat.', 'More weight without more strength is usually not muscle.');
  if (cause) return out('Holding', `${hold}. ${cause.line}`, cause.todo, cause.why);
  if (weeks >= R.easyWeeks) return out('Holding', `${hold}, after ${weeks} weeks without a break.`, easy, 'After about 8 weeks without a rest, an easy week can help you move again. If you feel fresh, skip it.');
  return out('Holding', `${hold}.`, 'Keep going, and look again in 4 weeks.', 'After the first months, slow progress is normal.');
}

export const bodyUnit = unit => unit === 'lbs' ? { weight: 'lbs', waist: 'in' } : { weight: 'kg', waist: 'cm' };
export const showWaist = (cm, unit) => Math.round((unit === 'lbs' ? cm / 2.54 : cm) * 10) / 10;
export const showWeight = (kg, unit) => Math.round((unit === 'lbs' ? kg * LB : kg) * 10) / 10;
export const readWaist = (x, unit) => unit === 'lbs' ? x * 2.54 : x;
export const readWeight = (x, unit) => unit === 'lbs' ? x / LB : x;
