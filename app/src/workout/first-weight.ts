// The first time with a planned weight the app fills one in. It is marked wherever it stands, so that nobody takes it for last time's weight or for one a coach chose.
import { exercise } from '../exercises/exercises';
import { lastTimes } from '../shared/store';
import { personOf } from '../together/turns';
import { plannedKg } from './plan';
import type { Item, Place, Target, WorkSet } from './types';

const first = (i: Item) => !lastTimes(i.ex, 1).length && !i.sets.some(q => q.done);
/** What was lifted some other day is written down as it was, never as it could have been. */
const today = (l: Place) => !l.later && !l.was;

/** Nothing is known yet: "?", or no extra weight and no help in an exercise with the own body. */
const open = (i: Item, q: WorkSet) => q.kg == null || (!q.kg && !q.band && exercise(i.ex).load === 'body');
const fillIn = (i: Item, q: WorkSet) => {
  if (!q.down) q.kg = plannedKg(i, q.bar) ?? q.kg;
};

/** Fills in the careful end of the plan where no weight is known. */
export function propose(i: Item): Item {
  if (first(i)) for (const q of i.sets) if (open(i, q)) fillIn(i, q);
  return i;
}
/** The sets whose weight is only the app's own idea, until the first one is done or the weight is changed. */
export function proposed(l: Place, i: Item): WorkSet[] {
  if (personOf(l) || !today(l) || !i.target?.kg || !first(i)) return [];
  return i.sets.filter(q => !q.drop && !q.down && q.kg != null && q.kg === plannedKg(i, q.bar));
}
/** Another target, or none. A weight that was only recommended goes along with it, one that somebody chose stays. */
export function retarget(l: Place, i: Item, target: Target | undefined) {
  const free = i.target?.kg ? proposed(l, i) : i.sets.filter(q => open(i, q));
  if (target) i.target = target;
  else delete i.target;
  if (personOf(l) || !today(l) || !first(i)) return;
  for (const q of i.sets) {
    if (free.includes(q)) q.kg = exercise(i.ex).load === 'body' ? 0 : null;
    if (free.includes(q) || q.kg == null) fillIn(i, q);
  }
}

/** The plan says the weight, and the person chose it over that of the last time. The reps stay as last time where the plan allows them. */
export function exactly(i: Item): Item {
  const [low, high] = i.target?.n ?? [1, Number.POSITIVE_INFINITY];
  for (const q of i.sets) {
    if (q.drop || q.down) continue;
    q.kg = plannedKg(i, q.bar) ?? q.kg;
    q.n = Math.min(high, Math.max(low, q.n));
  }
  return i;
}
