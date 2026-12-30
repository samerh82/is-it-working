// Made-up workouts for the example. Dates are counted back from today.
const set = (kg, reps, rpe = null, type = 'normal') => ({ type, kg, reps, rpe });
const lift = (id, title, ...sets) => ({ id, title, sets });

export function sample(now = Date.now()) {
  const at = d => new Date(now - d * 86400000).toISOString();
  const push = (d, bench, ohp, fly) => ({ title: 'Push', start: at(d), exercises: [
    lift('bench', 'Bench Press (Barbell)', set(40, 8, null, 'warmup'), ...bench), lift('ohp', 'Overhead Press (Dumbbell)', ...ohp), lift('fly', 'Cable Fly', ...fly)] });
  const pull = (d, row, pd) => ({ title: 'Pull', start: at(d), exercises: [lift('row', 'Seated Cable Row', ...row), lift('pd', 'Lat Pulldown (Cable)', ...pd)] });
  const legs = (d, squat, extra = []) => ({ title: 'Legs', start: at(d), exercises: [lift('squat', 'Squat (Barbell)', set(60, 5, null, 'warmup'), ...squat), ...extra] });
  const three = (kg, a, b, c, r) => [set(kg, a, r), set(kg, b, r && r + 0.5), set(kg, c, r && r + 1)];
  return [
    push(23, three(77.5, 8, 8, 8, 8), three(20, 10, 9, 8), three(15, 13, 12, 11)),
    pull(21, three(55, 10, 9, 9), three(50, 12, 11, 10)), legs(19, three(95, 8, 8, 8)),
    push(16, three(80, 7, 6, 6, 8), three(20, 10, 10, 9), three(15, 14, 13, 12)),
    pull(14, three(55, 10, 10, 9), three(52.5, 9, 9, 8)), legs(12, three(105, 4, 4, 3)),
    push(9, three(80, 8, 7, 7, 8), three(20, 10, 10, 9), three(15, 15, 13, 12)),
    pull(7, three(55, 10, 10, 10), three(52.5, 10, 9, 9)), legs(5, three(105, 4, 4, 4), [lift('press', 'Leg Press', ...three(140, 12, 12, 11))]),
    push(2, three(80, 8, 8, 8, 8), three(20, 10, 10, 10), three(15, 15, 14, 12)),
  ];
}
