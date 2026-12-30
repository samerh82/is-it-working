// How often is "Is it working?" wrong? Made-up lifters whose real progress is known. Run: node tests/sim.js
import { working } from '../web/working.js';

const NOW = Date.parse('2027-01-10T12:00:00Z');
/** t: true progress in % a month. every: days between sessions of a lift. own, day: ups and downs of one lift, and of a whole day. Returns the answers in %. */
export function run({ t = 0, every = 7, own = 0.035, day = 0.015, lifts = 8, weeks = 12 } = {}, times = 1500) {
  let seed = 11;
  const u = () => (seed = seed * 16807 % 2147483647) / 2147483647, normal = () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()), count = {};
  for (let i = 0; i < times; i++) {
    const when = []; for (let d = weeks * 7; d >= 2; d -= every) when.push(d);
    const days = when.map(() => normal() * day);
    const list = Array.from({ length: lifts }, (_, k) => ({ id: k, title: 'Lift ' + k, sessions: when.map((d, j) => {
      const max = 100 * (1 + t / 100 * (weeks * 7 - d) / 30) * (1 + days[j] + normal() * own), reps = Math.max(1, Math.min(15, Math.round((max / 80 - 1) * 30)));
      return { date: new Date(NOW - d * 864e5).toISOString(), sets: [0, 1, 2].map(x => ({ weight: 80, reps: Math.max(1, reps - x), rpe: null })) };
    }) }));
    const a = working(list, list[0].sessions.map(s => s.date), [], NOW).answer; count[a] = (count[a] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(count).map(([k, n]) => [k, Math.round(1000 * n / times) / 10]));
}
if (process.argv[1] === new URL(import.meta.url).pathname)
  for (const c of [{ t: 0 }, { t: 0, every: 3.5 }, { t: 0, own: 0.05 }, { t: 0, every: 3.5, own: 0.05, day: 0.03 }, { t: 1 }, { t: 2 }, { t: 2, every: 3.5 }, { t: 4 }, { t: -3 }]) console.log(JSON.stringify(c), JSON.stringify(run(c)));
