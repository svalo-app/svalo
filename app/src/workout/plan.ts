// Rules of a running workout: what is filled in, where to go next, when to rest. No drawing.
import { BAR_KG } from '../config';
import { exercise } from '../exercises/exercises';
import { baseId, KNOWN_VERSIONS } from '../exercises/versions';
import type { Advice, Item, Planned, Target, Template, Workout, WorkSet } from './types';
import { least } from './weight';

let count = 0;
/** Sorts by time, and is unique across phones: 6 random letters are 36^6 = 2.2 billion in the same millisecond. */
/** Begins with a moment, and whoever gets the id can read it. */
export const newId = (at = Date.now()) =>
  Math.floor(at).toString(36) +
  (count++ % 36).toString(36) +
  Array.from(crypto.getRandomValues(new Uint8Array(6)), b => (b % 36).toString(36)).join('');
export const pending = (i: Item) => i.sets.some(s => !s.done);
export const nextSet = (i: Item) => {
  const k = i.sets.findIndex(s => !s.done);
  return k < 0 ? i.sets.length - 1 : k;
};
export const doneSets = (w: Workout) => w.items.reduce((n, i) => n + i.sets.filter(s => s.done).length, 0);
export const openSets = (w: Workout) => w.items.reduce((n, i) => n + i.sets.filter(s => !s.done).length, 0);

/** Of one exercise. A plan from elsewhere may say anything. */
const MOST_SETS = 50;
/** Weight and reps come from the last time this exercise was done. Without a last time the weight stays empty and the reps are the middle of the target. */
export function makeItem(ex: string, last: Item | undefined, sets?: number, ss?: string, advice: Advice = {}): Item {
  const e = exercise(ex),
    old = (last?.sets ?? []).filter(s => s.done),
    aim = advice.target?.n,
    blank: WorkSet = {
      kg: e.load === 'body' ? 0 : e.load === 'band' ? 1 : null,
      n: aim ? Math.round((aim[0] + aim[1]) / 2) : e.timed ? 30 : 10,
    };
  const fill = (s: WorkSet | undefined): WorkSet =>
    s
      ? {
          kg: e.aided ? 0 : s.kg,
          n: s.n,
          ...(s.bar != null ? { bar: s.bar } : {}),
          ...(s.drop ? { drop: true } : {}),
          ...(s.down && e.negatives ? { down: true } : {}),
          ...(s.band && e.banded ? { band: s.band } : {}),
        }
      : { ...blank };
  const normal = old.filter(s => !s.drop),
    want = Math.min(MOST_SETS, sets ?? (normal.length || 3)),
    out: WorkSet[] = [];
  if (normal.length && want === normal.length)
    out.push(...old.map(fill)); // same length: drop sets come back too
  else for (let k = 0; k < want; k++) out.push(fill(normal[k] ?? normal.at(-1)));
  return { id: newId(), ex, sets: out, ...(ss ? { ss } : {}), ...adviceOf(advice) };
}
const adviceOf = (a: Advice): Advice => ({
  ...(a.target ? { target: a.target } : {}),
  ...(a.coach ? { coach: a.coach } : {}),
});
/** The target goes along to another version, but 10 kg extra is not 10 kg of help. */
export function targetFor(ex: string, was: string, target: Target | undefined): Pick<Advice, 'target'> {
  if (!target) return {};
  const [a, b] = [exercise(ex), exercise(was)];
  if (a.load === b.load && a.helped === b.helped && a.aided === b.aided) return { target };
  return target.n ? { target: { n: target.n } } : {};
}
/** Another exercise in the same place of a plan. What a coach wrote was about the old one, and so was the weight, unless it is only another way of it. */
export function putInstead(d: { items: Planned[] }, k: number, ex: string) {
  const { ex: was, target, coach: _, exact, ...rest } = d.items[k]!;
  const alike = !exercise(ex).timed === !exercise(was).timed;
  const reps = target?.n && alike ? { target: { n: target.n } } : {};
  const goal: Pick<Planned, 'target' | 'exact'> = baseId(ex) === baseId(was) ? targetFor(ex, was, target) : reps;
  d.items[k] = { ...rest, ex, ...goal, ...(exact && goal.target?.kg ? { exact } : {}) };
}
export const group = (w: Workout, i: Item) => (i.ss ? w.items.filter(o => o.ss === i.ss) : [i]);

/** Ways of one exercise that follow each other in a workout: for the person one exercise, for the records each way its own. */
export function kin(items: Item[], i: Item): Item[] {
  const at = items.indexOf(i);
  const like = (o: Item | undefined, p: Item) =>
    !!o &&
    baseId(o.ex) === baseId(i.ex) &&
    o.ss === i.ss &&
    (o.ex === p.ex || ![o.ex, p.ex].some(ex => KNOWN_VERSIONS.includes(ex)));
  let [a, b] = [at, at];
  while (like(items[a - 1], items[a]!)) a--;
  while (like(items[b + 1], items[b]!)) b++;
  return items.slice(a, b + 1);
}
/** After a set: which exercise comes next, and whether to rest first. In a superset the rest comes after the round. */
export function after(w: Workout, i: Item): { to: Item | null; rest: boolean } {
  const next = i.sets[nextSet(i)];
  if (next && !next.done && next.drop) return { to: i, rest: false };
  const g = group(w, i),
    at = g.indexOf(i);
  if (g.length > 1)
    for (const own of [false, true])
      for (let k = 1; k <= g.length; k++) {
        const o = g[(at + k) % g.length]!;
        // Another way of the same exercise is not the partner.
        if (pending(o) && (own || o === i || !kin(w.items, i).includes(o))) return { to: o, rest: own || at + k >= g.length };
      }
  if (pending(i)) return { to: i, rest: true };
  const n = w.items.length,
    from = w.items.indexOf(i);
  for (let k = 1; k < n; k++) {
    const o = w.items[(from + k) % n]!;
    if (pending(o)) return { to: o, rest: true };
  }
  return { to: null, rest: false };
}
/** Changing the weight carries on to the later sets that had the same weight and are not done yet. Another bar is taken for all sets still to do, and their plates stay as planned. */
export function setWeight(i: Item, k: number, kg: number, bar = i.sets[k]!.bar) {
  const now = i.sets[k]!,
    old = now.kg,
    was = now.bar,
    load = exercise(i.ex).load,
    put = (s: WorkSet) => {
      s.kg = kg;
      if (bar != null) s.bar = bar;
      else delete s.bar;
    };
  put(now);
  if (now.done) return;
  for (const s of i.sets.slice(k + 1))
    if (!s.done) {
      if (!s.drop && s.kg === old) put(s);
      else if (load === 'barbell' && bar != null && s.bar === was && bar !== (was ?? BAR_KG)) {
        if (s.kg != null) s.kg += bar - (was ?? BAR_KG);
        s.bar = bar;
      } else if (load === 'plates') {
        if (bar != null) s.bar = bar;
        else delete s.bar;
      }
    }
}
/** Changes a set and the ones after it that are still to do and were like it. A set that is done changes alone. */
function onward(i: Item, k: number, like: (a: WorkSet, b: WorkSet) => boolean, put: (s: WorkSet) => void) {
  const was = { ...i.sets[k]! };
  put(i.sets[k]!);
  if (!was.done) for (const s of i.sets.slice(k + 1)) if (!s.done && like(s, was)) put(s);
}
/** Reps, or seconds, as with the weight: the later sets that had the same number follow. A drop set keeps its own. */
export const setReps = (i: Item, k: number, n: number) =>
  onward(
    i,
    k,
    (a, b) => !a.drop && a.n === b.n,
    s => {
      s.n = n;
    },
  );
/** Machines that say how far it went and what it took. */
export const hasDisplay = (ex: string) => exercise(ex).needs.some(g => g.includes('ski-erg') || g.includes('rower'));
/** The highest numbers that can be meant: a day of skiing. */
export const FURTHEST = { m: 200_000, kcal: 20_000 };
export function setDisplay(s: WorkSet, seen: Pick<WorkSet, 'm' | 'kcal'>) {
  for (const k of ['m', 'kcal'] as const) {
    const n = Math.round(seen[k] ?? 0);
    if (n > 0 && n <= FURTHEST[k]) s[k] = n;
    else delete s[k];
  }
}
/** Not done after all: what was said about it goes with it. */
export function notDone(s: WorkSet) {
  delete s.done;
  delete s.rir;
  delete s.m;
  delete s.kcal;
}
export const setBand = (i: Item, k: number, band: WorkSet['band']) =>
  onward(
    i,
    k,
    (a, b) => a.band?.id === b.band?.id,
    s => {
      if (band) s.band = band;
      else delete s.band;
    },
  );
/** Whether any negatives were finished before. */
export const loweredBefore = (past: Workout[]) => past.some(w => w.items.some(i => i.sets.some(s => s.down && s.done)));
export const move = <T>(list: T[], from: number, to: number) => {
  const [q] = list.splice(from, 1);
  list.splice(to, 0, q!);
};
/** A superset of one is no superset. */
export function tidy(list: { ss?: string }[]) {
  for (const i of list) if (i.ss && list.filter(o => o.ss === i.ss).length < 2) delete i.ss;
}

export const planOf = (w: Workout): Planned[] =>
  w.items.map(i => ({ ex: i.ex, sets: i.sets.filter(s => !s.drop).length, ...(i.ss ? { ss: i.ss } : {}), ...adviceOf(i) }));
/** Without the mark that phones in sync give a set. */
const plain = (s: WorkSet): WorkSet => {
  if (!('id' in s)) return s;
  const { id: _, ...rest } = s;
  return rest;
};
/** The workout with its ticked sets only. */
export function onlyDone(w: Workout): Workout {
  const items = w.items.map(i => ({ ...i, sets: i.sets.filter(q => q.done).map(plain) })).filter(i => i.sets.length);
  tidy(items);
  return { ...w, items };
}
/** True when the finished workout is not the same exercises, order and set counts as its template. */
export function differs(w: Workout, t: Template) {
  // Sets done in several ways are one exercise, and the next workout remembers the ways by itself.
  const did = w.items
    .filter(i => kin(w.items, i)[0] === i)
    .map(i => {
      const all = kin(w.items, i);
      const as = all.length > 1 && t.items.find(p => baseId(p.ex) === baseId(i.ex));
      return [as ? as.ex : i.ex, all.flatMap(o => o.sets).filter(s => !s.drop).length];
    });
  return JSON.stringify(did) !== JSON.stringify(t.items.map(p => [p.ex, p.sets]));
}

/** The careful end of what was planned, for somebody who has no weight of their own yet: the lower weight, or the most help. */
export function plannedKg(i: Item, bar?: number): number | null {
  const e = exercise(i.ex);
  const kg = i.target?.kg;
  if (!kg || e.load === 'band' || e.aided) return null;
  return Math.max(kg[e.helped ? 1 : 0], least(e.load, bar)) || null;
}
