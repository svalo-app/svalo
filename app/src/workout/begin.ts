// The sets of a plan on the screen, and typing into them. How an exercise begins is in actions.ts: `begins`.
import type { Draft } from '../data/state';
import { type Exercise, exercise } from '../exercises/exercises';
import { num } from '../i18n/i18n';
import { versionName } from '../i18n/names';
import { S, update } from '../shared/store';
import { amount, weightless, weightText } from '../shared/words';
import { begins, type Desk, type Plan, placeIn, plain, removeFromPlan, typed } from './actions';
import type { Planned, WorkSet } from './types';
import { toShown } from './weight';

/** A set of a plan, and the exercise it is done with: that of the plan, or an easier version as the last time. */
export interface Begins extends WorkSet {
  ex: string;
}

export const setsOf = (d: Plan, p: Planned): Begins[] => plain(begins(d, p, d.on)).map(({ i, s }) => ({ ...s, ex: i.ex }));

const keep = (d: Draft, p: Planned, sets: Begins[]) => {
  d.begin = {
    ...d.begin,
    [placeIn(d.items, p)]: {
      at: Date.now(),
      sets: sets.map(({ kg, n }) => ({ kg, n })),
      ...(p.target ? { target: { ...p.target } } : {}),
    },
  };
};
/** How a plan was before the first key in a field. */
export interface Before {
  sets: Begins[];
  begin: Draft['begin'];
}
/** Another weight or other reps for one set. The later ones that had the same number follow, as during a workout. null: as before. */
export function typeSet(desk: Desk, p: Planned, { sets, begin }: Before, k: number, to: { kg: number } | { n: number } | null) {
  const now = sets[k];
  if (!now) return;
  update(s => {
    const d = s[desk]!;
    if (!to) {
      if (begin) d.begin = begin;
      else delete d.begin;
      return;
    }
    const like = (o: Begins) => o.ex === now.ex && ('kg' in to ? o.kg === now.kg : o.n === now.n);
    keep(
      d,
      p,
      sets.map((o, j) => (j === k || (j > k && like(o)) ? { ...o, ...to } : o)),
    );
  });
}
export const addSet = (desk: Desk, p: Planned) =>
  update(s => {
    const d = s[desk]!;
    const sets = setsOf(d, p);
    if (typed(d, p)) keep(d, p, [...sets, sets.at(-1)!]);
    p.sets = sets.length + 1;
  });
export function dropSet(desk: Desk, p: Planned, k: number) {
  const sets = setsOf(S[desk]!, p);
  if (sets.length < 2) return removeFromPlan(desk, S[desk]!.items.indexOf(p));
  update(s => {
    const d = s[desk]!;
    // Without the last one the others stay as they were. Any other one has to be remembered.
    if (typed(d, p) || k < sets.length - 1)
      keep(
        d,
        p,
        sets.filter((_, j) => j !== k),
      );
    p.sets = sets.length - 1;
  });
}
/** Exercises with a number of kilograms to type. */
export const weighs = (e: Exercise) => e.load !== 'band' && !weightless(e);
/** "70 kg". What a weight stands for is said in the workout, here only where it could be mistaken. */
const kilos = ({ ex, kg, bar }: Begins) => {
  const { load } = exercise(ex);
  const plain = kg != null && load !== 'pair' && load !== 'body' && S.settings.weight !== 'side';
  return plain ? `${num(kg)} kg` : weightText(ex, kg, bar);
};
/** "3 × 10 · 28 kg each", or set by set where the weight changes. */
export function setsLine(sets: Begins[]): string {
  const ways = [...new Set(sets.map(s => s.ex))];
  if (ways.length > 1)
    return ways.map(ex => [versionName(ex), setsLine(sets.filter(s => s.ex === ex))].filter(Boolean).join(' ')).join(', ');
  const [first] = sets;
  if (!first) return '';
  const e = exercise(first.ex);
  const n = (s: Begins) => amount(s.ex, s);
  if (weighs(e) && sets.some(s => s.kg !== first.kg))
    return sets.map(s => `${s.kg ? `${num(toShown(s.kg, e.load, S.settings.weight, s.bar))} kg × ` : ''}${n(s)}`).join(', ');
  const reps = sets.every(s => s.n === first.n) ? `${num(sets.length)} × ${n(first)}` : sets.map(n).join(', ');
  return first.kg && weighs(e) ? `${reps} · ${kilos(first)}` : reps;
}
