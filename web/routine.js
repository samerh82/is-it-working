// Changing weights in a Hevy routine, and putting them back. Used by the server for real routines and by the page for the example.
import { toUnit, LB } from './engine.js';

const WORK = s => s.type === 'normal' || s.type === 'failure';
const same = (a, b) => a == null || b == null ? a == b : Math.abs(a - b) < 0.02;     // Hevy rounds pounds a little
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

/** What sending would change: one row per lift, with a change per set. Only working sets at the routine's top weight, or with no weight yet. */
export function preview(routine, results, unit) {
  const by = new Map(results.map(r => [r.id, r])), count = {}, rows = [];
  for (const x of routine.exercises) {
    const id = x.exercise_template_id, nth = count[id] = (count[id] ?? -1) + 1, r = by.get(id);
    if (!r || r.weight == null || r.old) continue;
    const work = x.sets.map((s, set) => ({ s, set })).filter(o => WORK(o.s));
    const top = Math.max(0, ...work.map(o => o.s.weight_kg || 0));
    const hit = work.filter(o => !o.s.weight_kg || same(o.s.weight_kg, top));
    const changes = hit.filter(o => !o.s.weight_kg || toUnit(o.s.weight_kg, unit) !== r.weight).map(o => ({ id, nth, set: o.set, from: o.s.weight_kg ?? null, to: toKg(r.weight, unit) }));
    if (changes.length) rows.push({ id, title: x.title, verdict: r.verdict, from: top ? toUnit(top, unit) : null, to: r.weight, lighterStay: hit.length < work.length, changes });
  }
  return rows;
}

function find(routine, c) {
  let n = -1;
  for (const x of routine.exercises || []) if (x.exercise_template_id === c.id && ++n === c.nth) return x.sets?.[c.set];
}

/** A copy of the routine with the changes in it. Strict (sending): any surprise gives null. Not strict (undo): sets that were edited since are left alone and counted. */
export function apply(routine, changes, strict) {
  const next = structuredClone(routine); let skipped = 0;
  for (const c of changes) {
    const s = find(next, c);
    if (s && same(s.weight_kg, c.from)) s.weight_kg = c.to;
    else if (strict) return null;
    else skipped++;
  }
  return { routine: next, skipped };
}
export const reverse = changes => changes.map(c => ({ ...c, from: c.to, to: c.from }));

/** Undo data for a new send. Sends within 12 hours count as one, so a second send does not lose the first one's old weights. */
export function joinUndo(before, changes, now = Date.now()) {
  if (!before || now - new Date(before.at) > 12 * 3600e3) return changes;
  const key = c => [c.id, c.nth, c.set].join(), old = new Map(before.changes.map(c => [key(c), c]));
  const joined = changes.map(c => { const o = old.get(key(c)); old.delete(key(c)); return o && same(o.to, c.from) ? { ...c, from: o.from } : c; });
  return [...old.values(), ...joined];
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
  const skip = new Set(['updated_at', 'created_at']);
  const eq = (x, y, k, inNotes) => {
    if (typeof x === 'number' && typeof y === 'number') return Math.abs(x - y) < 0.02;
    if (x == null || y == null || typeof x !== 'object' || typeof y !== 'object') return (x ?? null) === (y ?? null);
    if (Array.isArray(x) !== Array.isArray(y) || Array.isArray(x) && x.length !== y.length) return false;
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(f => skip.has(f) || inNotes && f === 'id' || eq(x[f], y[f], f, inNotes || f === 'pinned_notes'));
  };
  return eq(a, b);
}
