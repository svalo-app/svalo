// The part of a plan that is work for the legs, and two ways to make it less.
import { exercise, region } from '../exercises/exercises';
import { tidy } from '../workout/plan';
import { musclesOf } from '../workout/score';
import type { Planned } from '../workout/types';

export const LEG_MUSCLES = ['quads', 'hamstrings', 'glutes', 'calves'].flatMap(r => region(r).muscles);
/** A muscle counts as a main one from this value on, as in the effort model. */
const MAIN = 0.7;
/** Where the plan says nothing about reps. */
const REPS = 10;
export const forLegs = ({ ex }: Pick<Planned, 'ex'>) => LEG_MUSCLES.some(m => (exercise(ex).muscles[m] ?? 0) >= MAIN);
/** Hard sets of the leg muscle that gets the most, by the app's own scoring, with 2 reps left in each set. */
export function legSets(items: Planned[]): number {
  const sets = musclesOf(
    items.map((i, k) => {
      const n = i.target?.n ? Math.round((i.target.n[0] + i.target.n[1]) / 2) : exercise(i.ex).timed ? 30 : REPS;
      return { id: String(k), ex: i.ex, sets: Array.from({ length: i.sets }, () => ({ kg: null, n, done: 1, rir: 2 })) };
    }),
    {},
    0,
  );
  return Math.max(0, ...LEG_MUSCLES.map(m => sets[m] ?? 0));
}
/** Half the sets for the legs, spread over the exercises: four times 3 becomes 2, 1, 2, 1. Each keeps at least one. */
export function halfLegs(items: Planned[]): Planned[] {
  let before = 0;
  return items.map(i => {
    if (!forLegs(i)) return i;
    const sets = Math.round((before + i.sets) / 2) - Math.round(before / 2);
    before += i.sets;
    return { ...i, sets: Math.max(1, sets) };
  });
}
export function withoutLegs(items: Planned[]): Planned[] {
  const out = items.filter(i => !forLegs(i)).map(i => ({ ...i }));
  tidy(out);
  return out;
}
