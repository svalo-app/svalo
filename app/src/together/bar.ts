// The plates while people take turns: what goes off and on for the next one, so that the least moves over all coming sets. The rule is in plates-rule.js.
import { BAR_KG } from '../config';
import type { Live } from '../data/state';
import { exercise } from '../exercises/exercises';
import { S } from '../shared/store';
import { platesHere } from '../workout/plates';
import type { Item, WorkSet } from '../workout/types';
import { type BarSet, type Load, loadsFor, near, type Plates, plan, swap, USUAL_PLATES } from './plates-rule.js';
import { coming, loaded } from './turns';

/** What the gym has, with as many of each as an ordinary one. */
const stock = (): Plates =>
  Object.fromEntries((S.live?.together?.kit?.plates ?? platesHere()).map(kg => [kg, USUAL_PLATES[kg] ?? 1]));
const barOf = (i: Item, s: WorkSet) => (exercise(i.ex).load === 'barbell' ? (s.bar ?? BAR_KG) : 0);
const sideOf = (i: Item, s: WorkSet) => (s.kg! - barOf(i, s)) / 2;
/** Without a rack or a bench the bar lies on its plates, so they have to be big ones. */
const fromFloor = (i: Item) => {
  const e = exercise(i.ex);
  return e.load === 'barbell' && !e.needs.some(all => all.some(p => /rack|bench/.test(p)));
};
export interface Turn {
  item: Item;
  set: WorkSet;
  side: number;
  /** On each side now, and what belongs there for this set. null: these plates cannot make this weight. */
  now: Load;
  load: Load | null;
  off: Load;
  on: Load;
  /** So much comes off that one side has to wait for the other. */
  tips: boolean;
  /** The nearest weights that can be loaded. */
  near: number[];
}
export function turnOfBar(l: Live, station: string): Turn | null {
  const t = l.together;
  const next = t ? coming(l, station) : [];
  const [first] = next;
  if (!t || !first || !loaded(first.item.ex)) return null;
  const { item, set } = first;
  const bar = barOf(item, set);
  const side = sideOf(item, set);
  if (side < 0) return null;
  const now = t.bar && t.bar.at === station && t.bar.bar === bar ? t.bar.load : [];
  const plates = stock();
  const sets = next.map(({ item: i, set: s }): BarSet => {
    const load = t.own[sideOf(i, s)];
    return { kg: s.kg!, bar: barOf(i, s), ...(load ? { load } : {}) };
  });
  const load =
    plan({ now, bar, sets, plates, floor: fromFloor(item), bigFirst: !(t.kit?.fewest ?? S.settings.fewest) }).loads[0] ?? null;
  const { off, on, bySides } = load ? swap(now, load) : { off: [], on: [], bySides: false };
  const around = load ? { below: null, above: null } : near(set.kg!, bar, plates);
  return {
    item,
    set,
    side,
    now,
    load,
    off,
    on,
    tips: bySides,
    near: [around.below, around.above].filter(kg => kg != null),
  };
}
/** The set was done, so these plates are on the bar now. */
export function keepBar(l: Live, station: string, turn = turnOfBar(l, station)) {
  if (!turn) return;
  if (turn.load) l.together!.bar = { at: station, bar: barOf(turn.item, turn.set), load: turn.load };
  else delete l.together!.bar;
}
/** Other ways to load the same weight, big plates inside, the fewest plates first. */
export const otherLoads = (side: number): Load[] =>
  loadsFor(side, stock())
    .sort((a, b) => a.length - b.length)
    .slice(0, 4);
