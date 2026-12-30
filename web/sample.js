// Made-up workouts and routines for the example. Dates are counted back from today.
const set = (kg, reps, rpe = null, type = 'normal') => ({ type, kg, reps, rpe });
const lift = (id, title, ...sets) => ({ id, title, sets });

export function sample(now = Date.now()) {
  const at = d => new Date(now - d * 86400000).toISOString();
  const push = (d, bench, ohp, fly) => ({ title: 'Push', routine: 'r-push', start: at(d), exercises: [
    lift('bench', 'Bench Press (Barbell)', set(40, 8, null, 'warmup'), ...bench), lift('ohp', 'Overhead Press (Dumbbell)', ...ohp), lift('raise', 'Lateral Raise (Dumbbell)', ...fly)] });
  const pull = (d, row, pd) => ({ title: 'Pull', routine: 'r-pull', start: at(d), exercises: [lift('row', 'Seated Cable Row', ...row), lift('pd', 'Lat Pulldown (Cable)', ...pd)] });
  const legs = (d, squat, extra = []) => ({ title: 'Legs', routine: 'r-legs', start: at(d), exercises: [lift('squat', 'Squat (Barbell)', set(60, 5, null, 'warmup'), ...squat), ...extra] });
  const three = (kg, a, b, c, r) => [set(kg, a, r), set(kg, b, r && r + 0.5), set(kg, c, r && r + 1)];
  return [
    push(72, three(70, 8, 8, 8, 8), three(17.5, 8, 8, 7), three(8, 11, 10, 10)), pull(70, three(50, 9, 9, 8), three(47.5, 9, 9, 8)), legs(68, three(95, 6, 6, 5)),
    push(65, three(72.5, 7, 7, 6, 8), three(17.5, 9, 8, 8), three(8, 12, 11, 10)), pull(63, three(50, 10, 9, 9), three(47.5, 10, 9, 9)), legs(61, three(95, 7, 6, 6)),
    push(58, three(72.5, 8, 7, 7, 8), three(17.5, 9, 9, 8), three(8, 12, 11, 11)), pull(56, three(50, 10, 10, 10), three(47.5, 10, 10, 9)), legs(54, three(95, 7, 7, 6)),
    push(51, three(72.5, 8, 8, 8, 8), three(17.5, 9, 9, 9), three(8, 13, 12, 11)), pull(49, three(52.5, 9, 9, 8), three(47.5, 10, 10, 9)), legs(47, three(95, 7, 7, 6)),
    push(44, three(75, 7, 6, 6, 8), three(17.5, 10, 9, 9), three(8, 13, 12, 11)), pull(42, three(52.5, 10, 9, 9), three(47.5, 11, 10, 9)), legs(40, three(95, 7, 7, 7)),
    push(37, three(75, 8, 7, 7, 8), three(17.5, 10, 10, 9), three(8, 13, 12, 12)), pull(35, three(52.5, 10, 10, 9), three(47.5, 11, 10, 10)), legs(33, three(95, 8, 7, 7)),
    push(30, three(75, 8, 8, 8, 8), three(17.5, 10, 10, 10), three(8, 14, 12, 11)), pull(27.5, three(52.5, 10, 10, 10), three(47.5, 12, 11, 10)), legs(26, three(95, 7, 6, 6)),
    push(23, three(77.5, 8, 8, 8, 8), three(20, 10, 9, 8), three(10, 10, 9, 8)), pull(21, three(55, 10, 9, 9), three(50, 10, 10, 10)), legs(19, three(100, 6, 5, 5)),
    push(16, three(80, 7, 6, 6, 8), three(20, 10, 10, 9), three(10, 11, 10, 9)), pull(14, three(55, 10, 10, 9), three(52.5, 9, 9, 8)), legs(12, three(105, 4, 4, 3)),
    push(9, three(80, 8, 7, 7, 8), three(20, 10, 10, 9), three(10, 12, 10, 10)), pull(7, three(55, 10, 10, 10), three(52.5, 10, 9, 9)), legs(5, three(105, 4, 4, 4), [lift('press', 'Leg Press', ...three(140, 12, 12, 11))]),
    push(2, three(80, 8, 8, 8, 8), three(20, 10, 10, 10), three(10, 12, 12, 11)),
  ];
}
export function sampleRoutines() {
  const ex = (id, title, kg, range, warm) => ({ exercise_template_id: id, title, sets: [...(warm ? [{ type: 'warmup', weight_kg: warm, rep_range: null }] : []), ...Array.from({ length: 3 }, () => ({ type: 'normal', weight_kg: kg, rep_range: range && { start: range[0], end: range[1] } }))] });
  return [
    { id: 'r-push', title: 'Push', updated_at: '1', exercises: [ex('bench', 'Bench Press (Barbell)', 80, [5, 8], 40), ex('ohp', 'Overhead Press (Dumbbell)', 20, null), ex('raise', 'Lateral Raise (Dumbbell)', 10, null)] },
    { id: 'r-pull', title: 'Pull', updated_at: '1', exercises: [ex('row', 'Seated Cable Row', 55, [6, 10]), ex('pd', 'Lat Pulldown (Cable)', 50, null)] },
    { id: 'r-legs', title: 'Legs', updated_at: '1', exercises: [ex('squat', 'Squat (Barbell)', 105, [5, 8], 60), ex('press', 'Leg Press', 140, null)] },
  ];
}
/** Body weight every week, waist once a month. */
export function sampleBody(now = Date.now()) {
  const at = d => new Date(now - d * 86400000).toISOString().slice(0, 10), waist = { 68: 84, 40: 84.5, 5: 84 };
  return [68, 61, 54, 47, 40, 33, 26, 19, 12, 5].map((d, i) => ({ date: at(d), kg: [78.1, 78.3, 78.2, 78.6, 78.5, 78.9, 78.8, 79.1, 79.2, 79.3][i], cm: waist[d] ?? null }));
}
/** Exercise id -> [main muscle, helpers], as Hevy's exercise list says it. */
export const sampleMuscles = () => new Map([['bench', ['chest', ['triceps', 'shoulders']]], ['ohp', ['shoulders', ['triceps']]], ['raise', ['shoulders', []]], ['row', ['upper_back', ['biceps', 'lats']]], ['pd', ['lats', ['biceps']]], ['squat', ['quadriceps', ['glutes', 'hamstrings']]], ['press', ['quadriceps', ['glutes']]],
  ['s-bench', ['chest', ['triceps', 'shoulders']]], ['s-inc', ['chest', ['shoulders', 'triceps']]], ['s-sp', ['shoulders', ['triceps']]], ['s-leg', ['quadriceps', ['glutes', 'hamstrings']]], ['s-ext', ['quadriceps', []]], ['s-pd', ['lats', ['biceps']]]]);
/** A second made-up lifter, who does not get anywhere: a lot for the chest, little for the back, and no weight or waist numbers. */
export function sampleStuck(now = Date.now()) {
  const at = d => new Date(now - d * 86400000).toISOString(), sets = (kg, ...reps) => reps.map(r => set(kg, r)), up = (i, a, b) => i % 3 === 1 ? a : b, out = [];
  for (let i = 0; i < 10; i++) {
    const d = 67 - i * 7;
    out.push({ title: 'Day A', routine: 's-a', start: at(d), exercises: [lift('s-bench', 'Bench Press (Barbell)', ...sets(70, up(i, 8, 7), 7, 6, 6)), lift('s-leg', 'Leg Press', ...sets(140, up(i, 12, 11), 10, 10)), lift('s-sp', 'Shoulder Press (Machine)', ...sets(30, 10, up(i, 9, 10), 8))] });
    out.push({ title: 'Day B', routine: 's-b', start: at(d - 3), exercises: [lift('s-inc', 'Incline Bench Press (Dumbbell)', ...sets(24, up(i, 10, 9), 9, 8, 7)), lift('s-pd', 'Lat Pulldown (Cable)', ...sets(50, up(i, 10, 11), 9, 8)), lift('s-ext', 'Leg Extension (Machine)', ...sets(45, 12, up(i, 11, 12), 10))] });
  }
  return out;
}
export function stuckRoutines() {
  const ex = (id, title, kg, n, range) => ({ exercise_template_id: id, title, sets: Array.from({ length: n }, () => ({ type: 'normal', weight_kg: kg, rep_range: { start: range[0], end: range[1] } })) });
  return [{ id: 's-a', title: 'Day A', updated_at: '1', exercises: [ex('s-bench', 'Bench Press (Barbell)', 70, 4, [6, 10]), ex('s-leg', 'Leg Press', 140, 3, [8, 12]), ex('s-sp', 'Shoulder Press (Machine)', 30, 3, [8, 12])] },
    { id: 's-b', title: 'Day B', updated_at: '1', exercises: [ex('s-inc', 'Incline Bench Press (Dumbbell)', 24, 4, [8, 12]), ex('s-pd', 'Lat Pulldown (Cable)', 50, 3, [8, 12]), ex('s-ext', 'Leg Extension (Machine)', 45, 3, [10, 15])] }];
}
