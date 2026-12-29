// From logged sets to hard sets and colour per muscle, for a workout, week, month and year. No drawing.
import { P, setScore, role, fillRir, oneRepMax, workoutColour, periodColour } from './effort.js';
const HISTORY = 90; // days of earlier workouts used to judge how strong someone is

/** Hard sets per muscle for every workout, oldest first: [{ day, name, sets: { muscle: n } }]. day counts back from today. */
export function scoreLog(log, exercises) {
  const load = id => log.loads[id] || (e => e.load || e.variants[e.variant].load)(exercises.exercises.find(e => e.id === id)),
    past = {};
  const list = log.weeks
    .flatMap((week, w) => week.map(([id, d]) => ({ day: w * 7 + d, ...log.workouts[id] })))
    .sort((a, b) => b.day - a.day);
  return list.map(({ day, name, exercises: done }) => {
    const sets = {};
    for (const { exercise, sets: raw } of done) {
      const s = raw.map(([weight, reps, rir]) => ({ weight, reps, rir })),
        seen = (past[exercise] ||= []).filter(x => x.day - day <= HISTORY),
        best = seen.length ? Math.max(...seen.map(x => x.max)) : null;
      const left = fillRir(s, best),
        score = s.reduce((a, x, i) => a + setScore(x.reps, left[i]), 0);
      for (const [m, v] of Object.entries(load(exercise))) if (role(v)) sets[m] = (sets[m] || 0) + score * role(v);
      const rated = s.filter(x => x.rir != null).map(x => oneRepMax(x.weight, x.reps + x.rir));
      if (rated.length) past[exercise].push({ day, max: Math.max(...rated) });
    }
    return { day, name, sets };
  });
}

/** { muscle: { sets, colour } } for a period. Month and year give the average week. */
export function period(scored, weeks) {
  const out = {},
    put = (list, colour, share) => {
      const names = new Set(list.flatMap(o => Object.keys(o)));
      for (const m of names) {
        const v = list.map(o => o[m] || 0);
        out[m] = { sets: v.reduce((a, b) => a + b, 0) / share, colour: colour(v) };
      }
    };
  if (!weeks) {
    put([scored.at(-1).sets], v => workoutColour(v[0]), 1);
    return out;
  }
  const sums = Array.from({ length: weeks }, () => ({}));
  for (const w of scored) {
    const o = sums[Math.floor(w.day / 7)];
    if (o) for (const [m, v] of Object.entries(w.sets)) o[m] = (o[m] || 0) + v;
  }
  put(sums, periodColour, weeks);
  return out;
}
export const PERIODS = {
  workout: { name: 'Workout', weeks: 0, full: P.sessionFull, unit: 'hard sets' },
  week: { name: 'Week', text: 'Last 7 days', weeks: 1, full: P.weekFull, unit: 'hard sets' },
  month: { name: 'Month', text: 'Average week, last 4 weeks', weeks: 4, full: P.weekFull, unit: 'hard sets a week' },
  year: { name: 'Year', text: 'Average week, last 52 weeks', weeks: 52, full: P.weekFull, unit: 'hard sets a week' },
};
