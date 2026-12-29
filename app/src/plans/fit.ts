// Another exercise for the same job where a gym lacks something: first the ones we put in order for each place of a plan, then what works the same muscles.
import { exercise, mainMuscle } from '../exercises/exercises';
import { baseId } from '../exercises/versions';
import { type Answers, likeness, missing, possibleAs, substitutes } from '../gym/gym';
import { targetFor } from '../workout/plan';
import type { Planned } from '../workout/types';
import { type Range, SLOTS, type SlotId } from './goals';

/** Below this an exercise is not the same job any more, even with the same main muscle. Our judgement: a handstand push-up is no lateral raise. */
const ALIKE = 0.8;
/** A muscle counts as trained by an exercise from this value on. */
const MAIN = 0.7;

/** The first of these that the gym allows, also in another version, such as a row with another handle. */
function firstOf(from: string[], kit: Answers, not: string[]): string | undefined {
  const taken = new Set(not.map(baseId));
  const wanted = exercise(from[0]!);
  for (const id of from) {
    const e = taken.has(id) ? null : possibleAs(exercise(id), kit);
    if (e) return e.id;
  }
  return substitutes(wanted, kit).find(
    o =>
      !o.rare &&
      !missing(o, kit).length &&
      !taken.has(baseId(o.id)) &&
      (o.muscles[mainMuscle(wanted)] ?? 0) >= MAIN &&
      likeness(wanted, o) >= ALIKE,
  )?.id;
}
/** The exercise for one place of a plan. not: what the workout holds already. Nothing when the gym has nothing for it. */
export const chosen = (id: SlotId, kit: Answers, not: string[] = []) => firstOf(SLOTS[id].from, kit, not);

/** For filling up, where no goal says how many reps, and where a heavy lift became one that cannot be made heavy. */
export const USUAL: Range = [8, 15];
/** Heavy sets of a barbell lift say nothing about a push-up or a band. */
export function repsFor(ex: string, wanted: string, n: Range): Range {
  const [e, w] = [exercise(ex), exercise(wanted)];
  const light = e.load === 'band' || (e.load === 'body' && w.load !== 'body');
  return light && !e.timed && n[1] <= USUAL[0] ? USUAL : n;
}

/** The exercise itself, then the others for its job: those of the place where it stands highest. */
function others(ex: string): string[] {
  const id = baseId(ex);
  const places = Object.values(SLOTS)
    .map(s => s.from)
    .filter(from => from.includes(id))
    .sort((a, b) => a.indexOf(id) - b.indexOf(id));
  return [id, ...(places[0] ?? []).filter(o => o !== id)];
}
/** A workout with only what the gym allows. What has no fitting other one stays, so that nothing vanishes unseen. */
export function fitted<T extends Planned>(items: T[], kit: Answers): { items: T[]; swapped: number } {
  const lacks = (i: T) => missing(exercise(i.ex), kit).length > 0;
  const held = items.map(i => i.ex);
  let swapped = 0;
  const out = items.map((i, k) => {
    if (!lacks(i)) return i;
    const ex = firstOf(
      others(i.ex),
      kit,
      held.filter((_, q) => q !== k),
    );
    if (!ex) return i;
    held[k] = ex;
    swapped++;
    const { target, coach: _, ...rest } = i;
    // A hold cannot take over reps, nor the other way round.
    const same = !exercise(ex).timed === !exercise(i.ex).timed ? targetFor(ex, i.ex, target).target : undefined;
    return { ...rest, ex, ...(same ? { target: { ...same, ...(same.n ? { n: repsFor(ex, i.ex, same.n) } : {}) } } : {}) } as T;
  });
  return { items: out, swapped };
}
