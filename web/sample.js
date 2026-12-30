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
    push(30, three(75, 8, 8, 8, 8), three(17.5, 10, 10, 10), three(8, 14, 12, 11)), pull(28, three(52.5, 10, 10, 10), three(47.5, 12, 11, 10)), legs(26, three(95, 7, 6, 6)),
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
