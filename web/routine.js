// Changing weights in a Hevy routine, and putting them back. Used by the server for real routines and by the page for the example.
import { toUnit, LB } from './engine.js';

const WORK = s => s.type === 'normal' || s.type === 'failure';
const same = (a, b) => a == null || b == null ? a == b : Math.abs(a - b) < 0.02;     // Hevy rounds pounds a little
/** A change is a weight, or with kind 'reps' a rep range { start, end }. */
const isReps = c => c.kind === 'reps';
const sameValue = (c, a, b) => isReps(c) ? !!a && !!b && a.start === b.start && a.end === b.end : same(a, b);
const isRange = x => x?.start > 0 && x?.end >= x.start;
export const toKg = (w, unit) => unit === 'lbs' ? Math.round(w / LB * 1000) / 1000 : w;

/** The rep range the user set in a routine for this lift, or null. */
export function routineRange(routine, id) {
  for (const x of routine?.exercises || []) if (x.exercise_template_id === id)
    for (const s of x.sets) { const r = s.rep_range; if (WORK(s) && r?.start > 0 && r?.end >= r.start) return [r.start, r.end]; }
  return null;
}

/** How many sets the routine has for this lift at its top weight (or with no weight yet), or null. */
export function routineSets(routine, id) {
  const x = routine?.exercises.find(e => e.exercise_template_id === id), work = x?.sets.filter(WORK) || [], top = Math.max(0, ...work.map(s => s.weight_kg || 0));
  return work.filter(s => !s.weight_kg || same(s.weight_kg, top)).length || null;
}

/** The top working weight the routine has for this lift, in the user's unit, or null. */
export function routineTop(routine, id, unit) {
  const top = Math.max(0, ...(routine?.exercises || []).filter(x => x.exercise_template_id === id).flatMap(x => x.sets).filter(WORK).map(s => s.weight_kg || 0));
  return top ? toUnit(top, unit) : null;
}

/** What sending would change: one row per lift, with a change per set. Only working sets at the routine's top weight, or with no weight yet.
    A target you picked (`newTarget`) also replaces the old rep range, only in working sets that have exactly that range. */
export function preview(routine, results, unit) {
  const by = new Map(results.map(r => [r.id, r])), count = {}, rows = [];
  for (const x of routine.exercises) {
    const id = x.exercise_template_id, nth = count[id] = (count[id] ?? -1) + 1, r = by.get(id);
    if (!r || r.weight == null || r.old || r.ask) continue;
    const work = x.sets.map((s, set) => ({ s, set })).filter(o => WORK(o.s));
    const top = Math.max(0, ...work.map(o => o.s.weight_kg || 0));
    const hit = work.filter(o => !o.s.weight_kg || same(o.s.weight_kg, top));
    const changes = hit.filter(o => !o.s.weight_kg || toUnit(o.s.weight_kg, unit) !== r.weight).map(o => ({ id, nth, set: o.set, from: o.s.weight_kg ?? null, to: toKg(r.weight, unit) }));
    const old = r.newTarget && work.map(o => o.s.rep_range).find(isRange), [start, end] = r.newTarget || [], differs = old && (old.start !== start || old.end !== end);
    const reps = differs ? work.filter(o => isRange(o.s.rep_range) && o.s.rep_range.start === old.start && o.s.rep_range.end === old.end).map(o => ({ id, nth, set: o.set, kind: 'reps', from: { start: old.start, end: old.end }, to: { start, end } })) : [];
    if (changes.length || reps.length) rows.push({ id, title: x.title, verdict: r.verdict, from: top ? toUnit(top, unit) : null, to: r.weight, weight: changes.length > 0, reps: reps.length ? { from: [old.start, old.end], to: [start, end] } : null, lighterStay: changes.length > 0 && hit.length < work.length, changes: [...changes, ...reps] });
  }
  return rows;
}

function find(routine, c) {
  let n = -1;
  for (const x of routine.exercises || []) if (x.exercise_template_id === c.id && ++n === c.nth) return x.sets?.[c.set];
}

// Warm-up sets: one fairly heavy set on the first push and the first pull, two on the first leg lift, none on the rest.
const PLAN = { push: [[0.75, 4]], pull: [[0.75, 4]], leg: [[0.5, 5], [0.75, 3]] };
export function pattern(title) {
  if (/leg press|squat|deadlift|lunge|hip thrust/i.test(title)) return 'leg';
  if (/\brow\b|pull ?-?down|pull ?-?up|chin ?-?up/i.test(title) && !/upright|straight arm/i.test(title)) return 'pull';
  if (/(bench|chest|shoulder|overhead|incline|decline|military|floor|arnold).*press|press.*(chest|shoulder)/i.test(title)) return 'push';
  return null;
}
/** The warm-up sets a routine could get. Lifts that already have some are left alone. Weights go down to one the gym has. */
export function warmups(routine, results, unit) {
  const by = new Map(results.map(r => [r.id, r])), count = {}, seen = new Set(), out = [];
  for (const x of routine.exercises) {
    const id = x.exercise_template_id, nth = count[id] = (count[id] ?? -1) + 1, kind = pattern(x.title), r = by.get(id);
    if (!kind || seen.has(kind) || /assisted/i.test(x.title)) continue;
    seen.add(kind);                                                    // also when it has warm-ups already: the first one is taken care of
    if (x.sets.some(s => s.type === 'warmup')) continue;
    const top = Math.max(0, ...x.sets.filter(WORK).map(s => s.weight_kg || 0)), work = r && !r.old && r.weight != null ? r.weight : top ? toUnit(top, unit) : 0, bar = /barbell/i.test(x.title) ? (unit === 'lbs' ? 45 : 20) : 0, step = r?.step || (unit === 'lbs' ? 5 : 2.5), sets = [];
    if (!work) continue;
    for (const [part, reps] of work <= (unit === 'lbs' ? 45 : 20) ? PLAN[kind].slice(-1) : PLAN[kind]) {
      const w = Math.round((work - Math.ceil(work * (1 - part) / step - 1e-9) * step) * 100) / 100;       // whole steps below the working weight
      if (w > Math.max(unit === 'lbs' ? 11 : 5, bar - 1e-9) && w < work && !sets.some(s => s.weight === w)) sets.push({ weight: w, kg: toKg(w, unit), reps });
    }
    if (sets.length) out.push({ id, nth, title: x.title, len: x.sets.length, sets });
  }
  return out;
}
const asSet = s => ({ type: 'warmup', weight_kg: s.kg, reps: s.reps, rep_range: { start: s.reps, end: null } });
const isOurs = (sets, add) => add.sets.every((a, i) => sets[i]?.type === 'warmup' && same(sets[i].weight_kg, a.kg) && (sets[i].reps ?? sets[i].rep_range?.start) === a.reps);

/** A copy of the routine with the changes in it. Strict (sending): any surprise gives null. Not strict (undo): sets that were edited since are left alone and counted. */
export function apply(routine, changes, strict, add = []) {
  const next = structuredClone(routine), shift = new Map(); let skipped = 0;
  const lift = a => { let n = -1; return next.exercises.find(x => x.exercise_template_id === a.id && ++n === a.nth); };
  if (!strict) for (const a of add) {                                  // undo: our warm-ups go first, so the other sets are back in their old places
    const x = lift(a);
    if (x && isOurs(x.sets, a)) x.sets.splice(0, a.sets.length);
    else { skipped++; if (x && x.sets.length > a.len) shift.set(a.id + ' ' + a.nth, x.sets.length - a.len); }
  }
  for (const c of changes) {
    const s = find(next, shift.size ? { ...c, set: c.set + (shift.get(c.id + ' ' + c.nth) || 0) } : c);
    const field = isReps(c) ? 'rep_range' : 'weight_kg';
    if (s && sameValue(c, s[field], c.from)) s[field] = isReps(c) ? { ...c.to } : c.to;
    else if (strict) return null;
    else skipped++;
  }
  if (strict) for (const a of add) {
    const x = lift(a);
    if (!x || x.sets.length !== a.len || x.sets.some(s => s.type === 'warmup')) return null;
    x.sets.unshift(...a.sets.map(asSet));
  }
  return { routine: next, skipped };
}
export const reverse = changes => changes.map(c => ({ ...c, from: c.to, to: c.from }));

/** Undo data for a new send. Sends within 12 hours count as one, so a second send does not lose the first one's old weights. */
export function joinUndo(before, changes, now = Date.now(), add = []) {
  if (!before || now - new Date(before.at) > 12 * 3600e3) return { changes, add };
  const added = before.add || [], ours = c => added.find(a => a.id === c.id && a.nth === c.nth)?.sets.length || 0;
  changes = changes.map(c => ({ ...c, set: c.set - ours(c) }));          // places are counted without the warm-ups we added earlier
  const key = c => [c.id, c.nth, c.set, c.kind || ''].join(), old = new Map(before.changes.map(c => [key(c), c]));
  const joined = changes.map(c => { const o = old.get(key(c)); old.delete(key(c)); return o && sameValue(c, o.to, c.from) ? { ...c, from: o.from } : c; });
  return { changes: [...old.values(), ...joined], add: [...added, ...add] };
}

/** Hevy replaces the whole routine on every save, so everything it gave us goes back. */
export function body(r) {
  const out = { title: r.title, folder_id: r.folder_id ?? null, exercises: r.exercises.map(x => ({
    exercise_template_id: x.exercise_template_id, superset_id: x.superset_id ?? null, rest_seconds: x.rest_seconds ?? null,
    pinned_notes: x.pinned_notes ? x.pinned_notes.map(n => ({ content: n.content })) : x.notes ? [{ content: x.notes }] : [],
    sets: x.sets.map(s => {
      const o = { type: s.type, weight_kg: s.weight_kg ?? null, reps: s.reps ?? null, distance_meters: s.distance_meters ?? null, duration_seconds: s.duration_seconds ?? null, custom_metric: s.custom_metric ?? null };
      if (s.rep_range) o.rep_range = { start: s.rep_range.start ?? null, end: s.rep_range.end ?? null };      // Hevy refuses rep_range: null
      return o;
    }) })) };
  if ('notes' in r) out.notes = r.notes;
  return { routine: out };
}

/** True when two versions of a routine are the same in everything a person can see. */
export function equal(a, b) {
  const skip = new Set(['updated_at', 'created_at', 'index']);         // index: only the place, and that is compared anyway
  const eq = (x, y, k, inNotes) => {
    if (typeof x === 'number' && typeof y === 'number') return Math.abs(x - y) < 0.02;
    if (x == null || y == null || typeof x !== 'object' || typeof y !== 'object') return (x ?? null) === (y ?? null);
    if (Array.isArray(x) !== Array.isArray(y) || Array.isArray(x) && x.length !== y.length) return false;
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(f => skip.has(f) || inNotes && f === 'id' || eq(x[f], y[f], f, inNotes || f === 'pinned_notes'));
  };
  return eq(a, b);
}
