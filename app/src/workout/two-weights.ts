// A plan from an AI or a friend names a weight, and the last times name another. What there is to choose, and what was chosen.
import { exercise } from '../exercises/exercises';
import { lastTimes } from '../shared/store';
import { make } from './actions';
import { tryToday } from './tip';
import type { Planned, Target } from './types';

/** A band and a machine that helps have no weight that a plan could name. */
const hasKg = (ex: string) => {
  const e = exercise(ex);
  return e.load !== 'band' && !e.aided;
};
/** What the app itself would begin with today, from the last times. Null where it knows nothing or has no weight to choose. */
export function ownKg(p: Planned): number | null {
  if (!hasKg(p.ex)) return null;
  const times = lastTimes(p.ex, 2);
  if (!times.length) return null;
  const { target, ...plain } = p;
  const i = make(p.ex, p.sets, undefined, { ...plain, ...(target?.n ? { target: { n: target.n } } : {}) });
  const tip = tryToday({ workout: { start: Date.now() } }, i, times, false);
  const kg = tip && tip.kind !== 'rep' ? Math.abs(tip.kg) : i.sets.find(q => !q.down)?.kg;
  return kg || null;
}
/** The two weights a plan from somewhere else leaves to choose between, or null when there is nothing to choose. */
export function twoKg(p: Planned): { planned: [number, number]; own: number } | null {
  const planned = p.target?.kg;
  const own = planned ? ownKg(p) : null;
  return planned && own != null && (own < planned[0] || own > planned[1]) ? { planned, own } : null;
}
/** Items as they were chosen: the planned weight, or none and with it that of the last time. today: for a workout now, not for a template. */
export const asChosen = (items: Planned[], today: boolean): Planned[] =>
  items.map(({ exact, target, ...p }) => {
    const { kg, ...reps } = target ?? {};
    const aim: Target = kg && exact !== false ? { kg, ...reps } : reps;
    return {
      ...p,
      ...(Object.keys(aim).length ? { target: aim } : {}),
      ...(today && exact && kg && hasKg(p.ex) ? { exact } : {}),
    };
  });
