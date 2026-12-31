// Starting values from studies, listed in training-defaults.json. Each says how sure it is. The person can change every one of them.
import { type Exercise, exercise, mainMuscle } from '../exercises/exercises';
import { baseId } from '../exercises/versions';
import DATA from './training-defaults.json';
import type { Item, Workout } from './types';
import { loadable } from './weight';

type Class = 'large' | 'small' | 'light';
const REST = DATA.rest as unknown as {
  classes: Record<Class | 'heavy', { value: number; repsUpTo?: number }>;
  exercises: Record<string, { class: Class } | Class>;
  other: { value?: number; class?: Class } | Class;
};
/** A name from data may be one every object has, such as "constructor". */
const own = <T>(o: Record<string, T>, k: string): T | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);
const named = (c: unknown): Class | undefined =>
  typeof c === 'string' ? (c as Class) : (c as { class?: Class } | undefined)?.class;
const classOf = (ex: string): Class => {
  // One the person made rests like the exercise it was made from.
  const id = exercise(ex).own?.like ?? baseId(ex);
  const drawn = exercise(id).motion?.[0] ?? '';
  return named(own(REST.exercises, id)) ?? named(own(REST.exercises, drawn)) ?? named(REST.other) ?? 'small';
};
/** Seconds of rest after a set. */
export function restFor(ex: string, reps: number): number {
  const c = classOf(ex);
  const heavy = REST.classes.heavy;
  return c === 'large' && !exercise(ex).timed && reps <= (heavy.repsUpTo ?? 5) ? heavy.value : REST.classes[c].value;
}

const OPPOSITE = DATA.pairs.opposite.pairs;
/** How well two exercises go together as a superset: opposite muscles keep the reps up, the same main muscle costs some. */
export function pairing(a: Exercise, b: Exercise): 'opposite' | 'same' | 'other' {
  const [x, y] = [mainMuscle(a), mainMuscle(b)];
  if (x === y) return 'same';
  return OPPOSITE.some(([p, q]) => (p === x && q === y) || (p === y && q === x)) ? 'opposite' : 'other';
}

const WARM = DATA.warmup;
/** Lighter sets to do before the first heavy exercise for a muscle. Only a hint, nothing is logged. */
export function warmUpSets(w: Workout, i: Item): { kg: number; reps: number }[] {
  const e = exercise(i.ex);
  const first = i.sets[0];
  if (!first?.kg || classOf(i.ex) !== 'large' || !WARM.when.load.includes(e.load) || i.sets.some(s => s.done)) return [];
  const before = w.items.slice(0, w.items.indexOf(i));
  if (before.some(o => mainMuscle(exercise(o.ex)) === mainMuscle(e))) return [];
  const out: { kg: number; reps: number }[] = [];
  for (const s of WARM.sets.value) {
    const kg = loadable(first.kg * s.share, e.load, first.bar);
    if (kg > 0 && kg < first.kg && kg !== out.at(-1)?.kg) out.push({ kg, reps: s.reps });
  }
  return out;
}

/** Hard sets a week from which most of the growth comes. */
export const WEEK_GOOD = DATA.sets.weekGood.value[0]!;
/** Hard sets of a muscle past which studies found little or nothing more: in a week, and in one workout (weak: one preprint). They still count. */
export const PLENTY = { week: DATA.sets.weekGood.value[1]!, workout: DATA.sets.workoutMost.value };
export const RECOVERY_HOURS = DATA.recovery.value;
interface Hint {
  note: string;
  note_cs: string;
  sources: { text: string; url: string }[];
}
export function hintFor(ex: string): Hint | undefined {
  const o = own(DATA.tips as Record<string, { note: string; note_cs: string; from: string[] }>, baseId(ex));
  if (!o) return undefined;
  const all = DATA.sources as Record<string, { text: string; url: string }>;
  return { note: o.note, note_cs: o.note_cs, sources: o.from.flatMap(id => all[id] ?? []) };
}
