// Taking Turns: who comes next, at which exercise, and what a round is. No drawing, no saving.
import type { Live } from '../data/state';
import { exercise } from '../exercises/exercises';
import { baseId } from '../exercises/versions';
import { group, nextSet, pending } from '../workout/plan';
import type { Item, Place, WorkSet } from '../workout/types';
import type { Person, Together, Way } from './types';

/** The one whose phone it is. */
export const OWNER = 'me';
/** Five would rest longer than any of them needs, see the design. */
export const MOST = 4;

/** False when the record is damaged. The owner's own workout goes on without it. */
export const fits = (t: Together) =>
  [t.order, t.people, t.away].every(Array.isArray) &&
  [t.ways, t.same, t.own].every(o => !!o && typeof o === 'object') &&
  (!t.link || (!!t.link.regs && typeof t.link.regs === 'object' && (!t.kit || Array.isArray(t.kit.plates)))) &&
  t.order.includes(OWNER) &&
  t.order.includes(t.turn) &&
  t.order.every(id => id === OWNER || t.people.some(p => p.id === id)) &&
  t.people.every(
    p => typeof p.name === 'string' && Array.isArray(p.workout?.items) && p.workout.items.every(i => i.sets?.length),
  );

export const placeOf = (l: Live, id: string): Place => l.together?.people.find(p => p.id === id) ?? l;
/** What a screen over the workout was opened for, and where that person stands by now. See pin.ts. */
export interface Pin {
  id: string;
  item: string;
  set: string | undefined;
  next?: { item: string; set: number };
}
let pin: Pin | null = null;
export const pinned = () => pin;
export const pinTo = (p: Pin | null) => {
  pin = p;
};
/** Whose sets are open: of the one whose turn it is. With phones in sync the turn goes on at once, and a question that this phone still asks comes first. */
export const deskId = (l: Live): string =>
  (l.together?.link && (pin && l.together.order.includes(pin.id) ? pin.id : present(l).find(id => placeOf(l, id).ask))) ||
  (l.together?.turn ?? OWNER);
/** Without others that is the owner. */
export const deskOf = (l: Live): Place => (l.together ? placeOf(l, deskId(l)) : l);
/** Whether this phone asks somebody about effort: its owner, and who has no phone of their own. */
export const asksHere = (l: Live, p: Place) => !l.together?.link || !personOf(p)?.phone;
/** Whose sets this phone keeps at the end. Whoever has a phone of their own keeps them there; for the others it is the phone that started, or the last one left. */
export const keepsHere = (l: Live, p: Place) => {
  const link = l.together?.link;
  if (!link) return true;
  return !personOf(p)?.phone && (link.starter || !present(l).some(id => personOf(placeOf(l, id))?.phone));
};
/** Everybody whose sets are saved on this phone. */
export const keptHere = (l: Live) => everybody(l).filter(p => !personOf(p) || keepsHere(l, p));
/** What somebody did according to this phone, while their own phone has never said that it knows. It may sleep in a locker until the room is gone, so this phone keeps it as well. */
export function unheard(l: Live, p: Place): Item[] {
  const link = l.together?.link;
  const person = personOf(p);
  if (!link || !person?.phone || keepsHere(l, p)) return [];
  const lost = (i: Item, q: WorkSet) => {
    const key = `d:${person.id}:${i.id}:${q.id}`;
    const done = link.regs[key]?.[3];
    return !!q.done && !(Array.isArray(done) && link.told?.[key] === done[0]);
  };
  return p.workout.items.map(i => ({ ...i, sets: i.sets.filter(q => lost(i, q)) })).filter(i => i.sets.length);
}
/** Who has to be done before this phone may finish. */
export const mustFinish = (l: Live) =>
  l.together?.link ? present(l).filter(id => id === OWNER || keepsHere(l, placeOf(l, id))) : present(l);
/** The person behind a place, or null for the owner. */
export const personOf = (p: Place): Person | null => ('name' in p ? (p as Person) : null);
/** Everybody, also who left. */
export const everybody = (l: Live): Place[] => (l.together ? l.together.order.map(id => placeOf(l, id)) : [l]);
/** Who is still there, in the order of the turns. */
export const present = (l: Live): string[] => l.together?.order.filter(id => !l.together!.away.includes(id)) ?? [OWNER];

export const stationOf = (l: Live, item: string) => l.together?.same[item] ?? item;
/** Somebody's exercise at a station: the one still to do, when it was swapped in the middle. */
export function itemAt(l: Live, p: Place, station: string): Item | undefined {
  const all = p.workout.items.filter(i => stationOf(l, i.id) === station);
  return all.find(pending) ?? all.at(-1);
}
/** An exercise and its superset partners. People take turns within these. */
export const stationsOf = (l: Live, p: Place, i: Item) => new Set(group(p.workout, i).map(o => stationOf(l, o.id)));

export function enter(p: Place, i: Item | null | undefined) {
  delete p.ask;
  delete p.hold;
  if (i) {
    p.item = i.id;
    p.set = nextSet(i);
  }
}
/** The ones after somebody, once round the circle. */
const after = (l: Live, id: string) => {
  const { order } = l.together!;
  const k = order.indexOf(id);
  const here = present(l);
  return [...order.slice(k + 1), ...order.slice(0, k)].filter(o => here.includes(o));
};
const on = (p: Place) => p.workout.items.find(i => i.id === p.item);
/** Whether somebody stands at one of these stations with a set to do. */
const waits = (l: Live, id: string, at: Set<string>) => {
  const i = on(placeOf(l, id));
  return !!i && pending(i) && at.has(stationOf(l, i.id));
};
/** After a set at these stations: who comes next. An open question comes first, then the others who wait there, then more sets of the same person. */
export function passOn(l: Live, at: Set<string>) {
  const t = l.together;
  if (!t) return;
  const now = placeOf(l, t.turn);
  const next = after(l, t.turn);
  const mine = present(l).includes(t.turn) ? [t.turn] : [];
  // With phones in sync nobody waits for an answer: the others may not even see the question.
  const asked = t.link ? undefined : [...next, ...mine].find(id => placeOf(l, id).ask);
  const drop = mine.length && now.workout.items.find(i => i.id === now.item && i.sets[now.set]?.drop && !i.sets[now.set]!.done);
  t.turn =
    asked ??
    (drop ? t.turn : undefined) ??
    next.find(id => waits(l, id, at)) ??
    mine.find(id => waits(l, id, at)) ??
    next.find(id => placeOf(l, id).workout.items.some(pending)) ??
    mine[0] ??
    next[0] ??
    t.turn;
}
/** Who could go now instead: the next one at the same exercise. */
export function skipTo(l: Live): string | undefined {
  if (!l.together) return undefined;
  const i = on(deskOf(l));
  return i && after(l, l.together.turn).find(id => waits(l, id, stationsOf(l, deskOf(l), i)));
}
/** Gives somebody the turn, at the exercise the others are at if they have it. */
export function giveTurn(l: Live, id: string, station?: string) {
  const p = placeOf(l, id);
  const i = station ? itemAt(l, p, station) : undefined;
  if (i && (i.id !== p.item || !p.ask)) enter(p, i);
  l.together!.turn = id;
}
/** Everybody goes to this exercise. The turn stays, unless there is nothing left to do for that person. */
export function goTo(l: Live, station: string) {
  const here = present(l);
  for (const id of here) {
    const p = placeOf(l, id);
    const i = itemAt(l, p, station);
    if (i) enter(p, i);
  }
  const at = new Set([station]);
  const t = l.together!;
  if (!waits(l, t.turn, at)) t.turn = here.find(id => waits(l, id, at)) ?? t.turn;
}
export function leave(l: Live, id: string) {
  const t = l.together!;
  if (t.away.includes(id) || present(l).length < 2) return;
  const p = placeOf(l, id);
  const i = on(p);
  const at = i ? stationsOf(l, p, i) : new Set<string>();
  t.away.push(id);
  for (const k of ['ask', 'rest', 'hold', 'warm'] as const) delete p[k];
  if (t.turn === id) passOn(l, at);
}

// ---- one by one, or a whole round

/** Who has a set to do at this station. */
export const waiting = (l: Live, station: string) =>
  present(l).filter(id => {
    const i = itemAt(l, placeOf(l, id), station);
    return !!i && pending(i);
  });
const nextOf = (l: Live, id: string, station: string): [Item, WorkSet] => {
  const i = itemAt(l, placeOf(l, id), station)!;
  return [i, i.sets[nextSet(i)]!];
};
export const loaded = (ex: string) => ['barbell', 'plates'].includes(exercise(ex).load);
/** One by one while somebody has to change plates in between or a clock runs, otherwise the whole round. */
function usualWay(l: Live, station: string): Way {
  const next = waiting(l, station).map(id => nextOf(l, id, station));
  if (next.some(([i]) => exercise(i.ex).timed)) return 'one';
  const plates = next.filter(([i]) => loaded(i.ex));
  const [first] = plates;
  const same = plates.every(([, s]) => s.kg != null && s.kg === first![1].kg && s.bar === first![1].bar);
  return same ? 'round' : 'one';
}
export const wayAt = (l: Live, station: string): Way =>
  waiting(l, station).length < 2 ? 'one' : (l.together!.ways[station] ?? usualWay(l, station));
/** From the first set on the way stays, whatever the weights do. */
export const keepWay = (l: Live, station: string) => {
  l.together!.ways[station] ??= usualWay(l, station);
};
/** The most sets anybody has left here. */
export const roundsLeft = (l: Live, station: string) =>
  Math.max(0, ...waiting(l, station).map(id => itemAt(l, placeOf(l, id), station)!.sets.filter(s => !s.done).length));

/** The coming sets at this station in the order they are lifted, for the plates. Somebody at another kind of exercise is not at this bar. */
export function coming(l: Live, station: string, rounds = 4): { item: Item; set: WorkSet }[] {
  const here = [l.together!.turn, ...after(l, l.together!.turn)].filter(id => waiting(l, station).includes(id));
  const lists = here.map(id => {
    const item = itemAt(l, placeOf(l, id), station)!;
    return item.sets.filter(s => !s.done).map(set => ({ item, set }));
  });
  const like = lists[0]?.[0] && baseId(lists[0][0].item.ex);
  const out: { item: Item; set: WorkSet }[] = [];
  for (let r = 0; r < rounds; r++)
    for (const all of lists) if (all[r] && baseId(all[r]!.item.ex) === like && all[r]!.set.kg != null) out.push(all[r]!);
  return out;
}
/** The last set anybody did, to take it back. */
export function lastDone(l: Live): { id: string; item: Item; k: number } | null {
  let last: { id: string; item: Item; k: number; at: number } | null = null;
  for (const id of present(l))
    for (const item of placeOf(l, id).workout.items)
      for (const [k, s] of item.sets.entries()) if (s.done && s.done >= (last?.at ?? 0)) last = { id, item, k, at: s.done };
  return last;
}
