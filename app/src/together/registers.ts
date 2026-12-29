// Phones in sync: what is shared, as small registers that join in any order, and the way between them and the workout. No drawing, no network.
// Every phone knows all registers. A write counts one up; the higher count wins, then the person's own phone, then the higher phone.
import type { Live } from '../data/state';
import { exercise, setGuests } from '../exercises/exercises';
import { isOwn, OWN_ID, type OwnExercise } from '../exercises/own';
import { cut, ID, line, ownLine, readOwnLine } from '../library/link';
import { S } from '../shared/store';
import { newId, nextSet, pending } from '../workout/plan';
import { SIZES } from '../workout/plates';
import type { Item, Place, Workout, WorkSet } from '../workout/types';
import { NAME_MOST } from './buddies';
import { repin, unpin } from './pin';
import { everybody, OWNER, passOn, pinned, placeOf, present, stationsOf } from './turns';
import type { Link, Person, Reg } from './types';

export const MOST = {
  people: 8,
  items: 40,
  sets: 50,
  regs: 6000,
  words: 6000,
  text: 48_000,
  count: 1_000_000,
  name: 80,
  band: 60,
  kg: 1000,
  reps: 3600,
  plates: 20,
} as const;
/** A tick from another phone starts the rest and the question only when it is this fresh. */
const FRESH = 10 * 6e4;

// ---- names of registers

/** As newId() makes them. Our own words among the ids, and names that every object has, are nobody's id. */
const isId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v) && ![OWNER, 'warm', 'constructor'].includes(v);
const isPhone = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{16}$/.test(v);
const whole = (v: unknown, least: number, most: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= least && v <= most;
const upTo = (v: unknown, most: number): v is number => typeof v === 'number' && v >= 0 && v <= most;
const list = (v: unknown, most: number): v is unknown[] => Array.isArray(v) && v.length <= most;
const words = (v: unknown, most: number): v is string => typeof v === 'string' && [...v].length <= most && line(v) === v;
const isExercise = (v: unknown): v is string => typeof v === 'string' && (OWN_ID.test(v) || (ID.test(v) && !isOwn(v)));
const flag = (v: unknown) => v === 0 || v === 1;
const plates = (v: unknown): v is number[] => list(v, MOST.plates) && v.every(n => upTo(n, 100) && n > 0);
/** Plates that a gym can have in the app. Any twenty sizes would keep the search for the easiest order busy for minutes. */
const kinds = (v: unknown) => plates(v) && v.every(kg => SIZES.includes(kg)) && once(v);
const once = (v: unknown[]) => new Set(v).size === v.length;

/** [weight, reps, bar, drop, negative, band] */
type SetValue = [number | null, number, number | null, 0 | 1, 0 | 1, [string, string, number | null] | 0];
/** When it was done, the exercise, and the reps left of somebody without a phone. 0: not done. */
type DoneValue = [number, string, number | null] | 0;
/** Exercise by exercise: id, exercise, superset, sets. */
type ListValue = [string, string, string, string[]][];

/** What each register is called, by its first letter, and what may be in it. Ids stand behind it, with colons. */
const KINDS: Record<string, { ids: number; ok: (v: unknown) => boolean }> = {
  // for everybody
  o: { ids: 0, ok: v => list(v, MOST.people) && v.every(isId) && once(v) }, // the order of the turns
  t: { ids: 0, ok: isId }, // whose turn
  x: { ids: 0, ok: v => words(v, MOST.name) }, // the name of the workout
  b: { ids: 0, ok: v => v === 0 || (list(v, 3) && v.length === 3 && isId(v[0]) && upTo(v[1], 100) && plates(v[2])) }, // on the bar
  q: { ids: 0, ok: v => list(v, 2) && v.length === 2 && kinds(v[0]) && flag(v[1]) }, // plates to use
  w: { ids: 1, ok: flag }, // a station: whole rounds
  m: { ids: 1, ok: isId }, // an exercise put in place of another: its station
  k: { ids: 1, ok: v => v === 0 || plates(v) }, // own way to load this many grams a side
  e: { ids: 1, ok: v => typeof v === 'string' && v.length <= 1000 && !!readOwnLine(v) }, // an exercise somebody made
  // for one person
  n: { ids: 1, ok: v => words(v, NAME_MOST) && v !== '' }, // name
  a: { ids: 1, ok: flag }, // left
  f: { ids: 1, ok: v => v === '' || isPhone(v) }, // their own phone
  g: { ids: 1, ok: v => v === 'warm' || isId(v) }, // at which exercise
  l: { ids: 1, ok: okList },
  s: { ids: 3, ok: okSet },
  d: { ids: 3, ok: okDone },
};
function okList(v: unknown): boolean {
  return (
    list(v, MOST.items) &&
    v.every(
      i =>
        list(i, 4) &&
        isId(i[0]) &&
        isExercise(i[1]) &&
        (i[2] === '' || isId(i[2])) &&
        list(i[3], MOST.sets) &&
        i[3].every(isId) &&
        once(i[3]),
    ) &&
    once((v as ListValue).map(i => i[0]))
  );
}
function okSet(v: unknown): boolean {
  if (!list(v, 6) || v.length !== 6) return false;
  const [kg, n, bar, drop, down, band] = v;
  const okBand =
    band === 0 ||
    (list(band, 3) &&
      typeof band[0] === 'string' &&
      /^[\w-]{1,60}$/.test(band[0]) &&
      words(band[1], MOST.band) &&
      band[1] !== '' &&
      (band[2] === null || upTo(band[2], MOST.kg)));
  return (
    (kg === null || upTo(kg, MOST.kg)) &&
    whole(n, 1, MOST.reps) &&
    (bar === null || upTo(bar, MOST.kg)) &&
    flag(drop) &&
    flag(down) &&
    okBand
  );
}
function okDone(v: unknown): boolean {
  if (v === 0) return true;
  return list(v, 3) && v.length === 3 && whole(v[0], 1, 1e14) && isExercise(v[1]) && (v[2] === null || whole(v[2], 0, 5));
}
/** The fixed form of a name. Nothing else ever becomes a key of an object here. */
function okKey(key: string): boolean {
  const [kind = '', ...ids] = key.split(':');
  if (!Object.hasOwn(KINDS, kind) || KINDS[kind]!.ids !== ids.length) return false;
  if (kind === 'k') return /^\d{1,7}$/.test(ids[0]!);
  if (kind === 'e') return OWN_ID.test(ids[0]!);
  return ids.every(isId);
}
/** The person a register is about. */
const about = (key: string) => (/^[nafglsd]:/.test(key) ? key.split(':')[1]! : '');

// ---- joining

const later = (a: Reg, b: Reg) => {
  for (const k of [0, 1, 2] as const) if (a[k] !== b[k]) return a[k] > b[k];
  return JSON.stringify(a[3]) > JSON.stringify(b[3]);
};
/** Takes in registers from another phone. Returns the names of those that are new here. */
export function merge(link: Link, from: Map<string, Reg>): Set<string> {
  const changed = new Set<string>();
  let many = Object.keys(link.regs).length;
  for (const [key, reg] of from) {
    const mine = link.regs[key];
    if (mine ? !later(reg, mine) : many >= MOST.regs) continue;
    if (!mine) many++;
    if (JSON.stringify(mine?.[3]) !== JSON.stringify(reg[3])) changed.add(key);
    link.regs[key] = reg;
  }
  return changed;
}

// ---- as text

/** Ids come again and again, so each is written once and then goes by its number. */
export function textOf(link: Link): string {
  const at = new Map<string, number>();
  const no = (w: string) => {
    if (!at.has(w)) at.set(w, at.size);
    return at.get(w)!;
  };
  const r = Object.entries(link.regs).map(([key, [count, own, phone, value]]) => {
    const [kind, ...ids] = key.split(':');
    return [kind, ids.map(no), count, own, no(phone), value];
  });
  return JSON.stringify({ v: 1, w: [...at.keys()], r });
}
/** What another phone sent. One wrong value drops its register. null: nothing to read here; 'newer': from a newer Svalo. */
export function readText(text: string): Map<string, Reg> | 'newer' | null {
  if (text.length > MOST.text) return null;
  let all: { v?: unknown; w?: unknown; r?: unknown } | null;
  try {
    all = JSON.parse(text);
  } catch {
    return null;
  }
  if (!all || typeof all !== 'object') return null;
  if (whole(all.v, 2, 1000)) return 'newer';
  const { w, r } = all;
  if (all.v !== 1 || !list(w, MOST.words) || !list(r, MOST.regs) || !w.every(o => typeof o === 'string' && o.length <= 40))
    return null;
  const out = new Map<string, Reg>();
  for (const one of r) {
    if (!list(one, 6) || one.length !== 6) continue;
    const [kind, ids, count, own, by, value] = one;
    if (typeof kind !== 'string' || !list(ids, 3) || ![...ids, by].every(n => whole(n, 0, w.length - 1))) continue;
    const key = [kind, ...ids.map(n => w[n as number])].join(':');
    const phone = w[by as number];
    if (!okKey(key) || !isPhone(phone) || !whole(count, 1, MOST.count) || !flag(own) || !KINDS[kind]!.ok(value)) continue;
    out.set(key, [count, own as 0 | 1, phone, value]);
  }
  return out;
}

// ---- from the workout

const grams = (side: string | number) => String(Math.round(Number(side) * 1000));
/** Everything shared, as it is in the workout now. Gives every set its id. */
function view(l: Live): Map<string, unknown> {
  const t = l.together!;
  const { me, name, phone } = t.link!;
  // An AI may call a superset "A". The others would refuse the whole list.
  const names = new Map<string, string>();
  for (const p of everybody(l))
    for (const i of p.workout.items)
      if (i.ss && !isId(i.ss)) {
        if (!names.has(i.ss)) names.set(i.ss, newId());
        i.ss = names.get(i.ss)!;
      }
  const out = new Map<string, unknown>();
  const shared = (id: string) => (id === OWNER ? me : id);
  out.set('o', t.order.map(shared));
  out.set('t', shared(t.turn));
  // Each may name their own workout. The training goes by the name of the phone that began it.
  if (t.link!.starter) out.set('x', cut(l.workout.name, MOST.name));
  out.set('b', t.bar ? [t.bar.at, t.bar.bar, t.bar.load] : 0);
  if (t.kit) out.set('q', [t.kit.plates, t.kit.fewest ? 1 : 0]);
  for (const [station, way] of Object.entries(t.ways)) out.set(`w:${station}`, way === 'round' ? 1 : 0);
  for (const [item, station] of Object.entries(t.same)) out.set(`m:${item}`, station);
  for (const [side, load] of Object.entries(t.own)) out.set(`k:${grams(side)}`, load);
  for (const id of t.order) {
    const p = placeOf(l, id);
    const who = shared(id);
    const theirs = id === OWNER ? phone : ((p as Person).phone ?? '');
    out.set(`n:${who}`, cut(id === OWNER ? name : (p as Person).name, NAME_MOST) || '?');
    out.set(`a:${who}`, t.away.includes(id) ? 1 : 0);
    out.set(`f:${who}`, theirs);
    out.set(`g:${who}`, p.item);
    out.set(
      `l:${who}`,
      p.workout.items.map(i => [i.id, i.ex, i.ss ?? '', i.sets.map(q => (q.id ??= newId()))]),
    );
    for (const i of p.workout.items) {
      const own = exercise(i.ex).own;
      if (own && isOwn(i.ex)) out.set(`e:${i.ex}`, ownLine(own, 'own-a', {}));
      for (const q of i.sets) {
        const { band } = q;
        out.set(`s:${who}:${i.id}:${q.id}`, [
          q.kg,
          q.n,
          q.bar ?? null,
          q.drop ? 1 : 0,
          q.down ? 1 : 0,
          band ? [band.id, cut(band.name, MOST.band) || '?', band.kg ?? null] : 0,
        ]);
        // How hard it was is between a person and their own phone.
        if (q.done) out.set(`d:${who}:${i.id}:${q.id}`, [Math.round(q.done), i.ex, theirs ? null : (q.rir ?? null)]);
      }
    }
  }
  return out;
}
/** How the workout looked when it was last compared. Without it, for example after a start, the registers themselves count. */
const before = new WeakMap<Link, Map<string, string>>();
const texts = (v: Map<string, unknown>) => new Map([...v].map(([k, o]) => [k, JSON.stringify(o)]));
/** After joining: everything that differs from the registers is this phone's to say. */
export const restate = (link: Link) => void before.delete(link);
/** After every change made here: writes down what is different. Returns whether there is something to send. */
export function note(l: Live): boolean {
  const link = l.together!.link!;
  const now = view(l);
  const said = texts(now);
  const was = before.get(link) ?? new Map(Object.entries(link.regs).map(([k, r]) => [k, JSON.stringify(r[3])]));
  before.set(link, said);
  // Taken back together with its set, or a way to load that is ours again.
  for (const [key, old] of was) if (/^[dk]:/.test(key) && old !== '0' && !now.has(key)) now.set(key, 0);
  let news = false;
  for (const [key, value] of now) {
    const text = JSON.stringify(value);
    // What the others would refuse stays here.
    if (was.get(key) === text || !okKey(key) || !KINDS[key[0]!]!.ok(value)) continue;
    const old = link.regs[key];
    if (JSON.stringify(old?.[3]) === text) continue;
    link.regs[key] = [Math.min(MOST.count, (old?.[0] ?? 0) + 1), about(key) === link.me ? 1 : 0, link.phone, JSON.parse(text)];
    news = true;
  }
  return news;
}

// ---- into the workout

export interface Hooks {
  /** An exercise that others added for this phone's owner. Their own phone knows their weights. */
  fill: (i: Item) => void;
  /** A set was ticked on another phone just now. */
  ticked: (p: Place, i: Item, at: number) => void;
}
const valueOf = <T>(link: Link, key: string) => link.regs[key]?.[3] as T | undefined;
/** Everybody the registers name, first those in the order of the turns. */
export function peopleIn(link: Link): string[] {
  const all = Object.keys(link.regs)
    .filter(k => k.startsWith('n:'))
    .map(k => k.slice(2))
    .sort();
  const order = (valueOf<string[]>(link, 'o') ?? []).filter(id => all.includes(id));
  return [...order, ...all.filter(id => !order.includes(id))].slice(0, MOST.people);
}
export const nameIn = (link: Link, id: string) => valueOf<string>(link, `n:${id}`) ?? '?';
export const phoneIn = (link: Link, id: string) => valueOf<string>(link, `f:${id}`) ?? '';
export const awayIn = (link: Link, id: string) => valueOf<number>(link, `a:${id}`) === 1;
export const titleIn = (link: Link) => valueOf<string>(link, 'x') ?? '';
export const exercisesOf = (link: Link, id: string) => (valueOf<ListValue>(link, `l:${id}`) ?? []).map(i => i[1]);
/** Exercises that somebody in this training made. */
function madeIn(link: Link): OwnExercise[] {
  return Object.entries(link.regs).flatMap(([key, r]) => {
    const got = key.startsWith('e:') ? readOwnLine(r[3] as string) : null;
    return got ? [{ ...got[1], id: key.slice(2) }] : [];
  });
}
/** Exercises of others that this person did as well. Without them their own history could not name them. */
export const adopt = (link: Link, w: Workout): OwnExercise[] =>
  madeIn(link).filter(o => w.items.some(i => i.ex === o.id) && !S.own.some(q => q.id === o.id));
export const showMade = (link: Link | undefined) => setGuests('turns', link ? madeIn(link) : []);

function put(q: WorkSet, [kg, n, bar, drop, down, band]: SetValue) {
  q.kg = kg;
  q.n = n;
  if (bar == null) delete q.bar;
  else q.bar = bar;
  if (drop) q.drop = true;
  else delete q.drop;
  if (down) q.down = true;
  else delete q.down;
  if (band) q.band = { id: band[0], name: band[1], ...(band[2] == null ? {} : { kg: band[2] }) };
  else delete q.band;
}
interface Ticked {
  i: Item;
  q: WorkSet;
}
/** One person's exercises and sets from the registers. What is there already stays the same object, as an undo may hold it. */
function follow(link: Link, id: string, p: Place, now: number): { fresh: Ticked[]; added: Item[]; undone: boolean } {
  const mine = id === link.me;
  const old = new Map(p.workout.items.map(i => [i.id, i]));
  const fresh: Ticked[] = [];
  const added: Item[] = [];
  let undone = false;
  // Nothing was heard of this person's list, so nothing is known against what is here.
  if (!link.regs[`l:${id}`]) return { fresh, added, undone };
  const set = (i: Item, key: string) => {
    const at = `${id}:${i.id}:${key}`;
    const value = valueOf<SetValue>(link, `s:${at}`);
    const have = old.get(i.id)?.sets.find(s => s.id === key);
    // A weight that the others refuse stays with whoever typed it.
    if (!value) return have ?? null;
    const q: WorkSet = have ?? { id: key, kg: null, n: 1 };
    put(q, value);
    const done = valueOf<DoneValue>(link, `d:${at}`);
    if (done) {
      if (!q.done) fresh.push({ i, q });
      // The clocks of two phones differ.
      q.done = Math.min(done[0], now);
      if (!phoneIn(link, id) || (mine && !have)) {
        if (done[2] == null) delete q.rir;
        else q.rir = done[2];
        // Answered on another phone.
        if (done[2] != null && p.ask === i.id && p.workout.items.find(o => o.id === i.id)?.sets[p.set]?.id === key) delete p.ask;
      }
    } else if (q.done) {
      delete q.done;
      delete q.rir;
      undone = true;
    }
    return q;
  };
  const items: Item[] = [];
  const known = new Set<string>();
  for (const [key, ex, ss, sets] of valueOf<ListValue>(link, `l:${id}`) ?? []) {
    const i: Item = old.get(key) ?? { id: key, ex, sets: [] };
    if (!old.has(key)) added.push(i);
    i.ex = ex;
    if (ss) i.ss = ss;
    else delete i.ss;
    const all = sets.map(q => set(i, q)).filter(q => q != null);
    for (const q of sets) known.add(`${key}:${q}`);
    i.sets = all;
    items.push(i);
  }
  // Done on one phone while another one took it off the list: it was trained, so it stays.
  for (const key of Object.keys(link.regs).sort()) {
    if (!key.startsWith(`d:${id}:`)) continue;
    const done = valueOf<DoneValue>(link, key);
    const [, , item = '', q = ''] = key.split(':');
    if (!done || known.has(`${item}:${q}`)) continue;
    let i = items.find(o => o.id === item);
    if (!i) {
      i = old.get(item) ?? { id: item, ex: done[1], sets: [] };
      i.sets = [];
      items.push(i);
    }
    const got = set(i, q);
    if (got) i.sets.splice(i.sets.filter(o => o.done).length, 0, got);
  }
  p.workout.items = items.filter(i => i.sets.length);
  return { fresh, added: added.filter(i => p.workout.items.includes(i)), undone };
}
/** Brings what is new in the registers into the workout. */
export function apply(l: Live, changed: Set<string>, hooks: Hooks, now = Date.now()) {
  const t = l.together!;
  const link = t.link!;
  const here = (id: string) => (id === link.me ? OWNER : id);
  const all = peopleIn(link);
  if (!all.includes(link.me)) all.push(link.me);
  if ([...changed].some(k => k.startsWith('e:'))) showMade(link);
  for (const id of all) {
    if (id === link.me || t.people.some(p => p.id === id)) continue;
    const workout = { id: newId(), name: l.workout.name, start: now, items: [] };
    t.people.push({ id, name: nameIn(link, id), workout, item: 'warm', set: 0 });
  }
  t.order = all.map(here);
  t.people = t.people.filter(p => all.includes(p.id));
  const empty: Item[] = [];
  const pin = pinned();
  const held = pin && t.order.includes(pin.id) ? placeOf(l, pin.id) : null;
  if (held) unpin(held, pin!);
  t.away = all.filter(id => awayIn(link, id)).map(here);
  for (const id of all) {
    const p = placeOf(l, here(id));
    if (id !== link.me) {
      const phone = phoneIn(link, id);
      (p as Person).name = nameIn(link, id);
      if (phone) (p as Person).phone = phone;
      else delete (p as Person).phone;
    }
    if (![...changed].some(k => about(k) === id)) continue;
    const { fresh, added, undone } = follow(link, id, p, now);
    if (id === link.me) empty.push(...added.filter(o => !o.sets.some(q => q.done)));
    const i = p.workout.items.find(o => o.id === p.item);
    if (undone) {
      delete p.rest;
      if (!i?.sets[p.set]?.done) delete p.ask;
    }
    if (p.ask && !p.workout.items.some(o => o.id === p.ask)) delete p.ask;
    if (p.hold && i?.sets[p.set]?.done !== undefined) delete p.hold;
    const last = fresh
      .filter(o => now - o.q.done! < FRESH)
      .sort((a, b) => a.q.done! - b.q.done!)
      .at(-1);
    if (last && !p.ask) {
      p.item = last.i.id;
      p.set = last.i.sets.indexOf(last.q);
      hooks.ticked(p, last.i, last.q.done!);
    }
    const to = changed.has(`g:${id}`) ? valueOf<string>(link, `g:${id}`) : undefined;
    if (to && !p.ask && !p.hold && (to === 'warm' || p.workout.items.some(o => o.id === to))) p.item = to;
    stand(p);
  }
  if (changed.has('t')) t.turn = here(valueOf<string>(link, 't')!);
  if (!t.order.includes(t.turn)) t.turn = OWNER;
  const bar = valueOf<[string, number, number[]] | 0>(link, 'b');
  if (bar) t.bar = { at: bar[0], bar: bar[1], load: [...bar[2]] };
  else delete t.bar;
  const kit = valueOf<[number[], 0 | 1]>(link, 'q');
  if (kit) t.kit = { plates: [...kit[0]], fewest: !!kit[1] };
  for (const key of changed) {
    const [kind, id = ''] = key.split(':');
    if (kind === 'w') t.ways[id] = valueOf(link, key) ? 'round' : 'one';
    if (kind === 'm') t.same[id] = valueOf<string>(link, key)!;
    if (kind === 'k') {
      const load = valueOf<number[] | 0>(link, key);
      if (load) t.own[Number(id) / 1000] = [...load];
      else delete t.own[Number(id) / 1000];
    }
  }
  // Two phones that were apart may have given the turn to somebody who has nothing left to do here.
  const now1 = placeOf(l, t.turn);
  const at = now1.workout.items.find(i => i.id === now1.item);
  if (present(l).length && (!present(l).includes(t.turn) || (at && !pending(at))))
    passOn(l, at ? stationsOf(l, now1, at) : new Set());
  if (held) repin(held, pin!);
  const said = texts(view(l));
  // A set that stays although somebody took it off the list goes into the list again, so that all phones have it in the same place.
  for (const key of said.keys()) if (key.startsWith('l:') && link.regs[key]) said.set(key, JSON.stringify(link.regs[key]![3]));
  before.set(link, said);
  // Only now, so that it counts as a change made here and goes to the others.
  for (const i of empty) hooks.fill(i);
}
/** On an exercise and a set that are there, the next one to do unless a question is open. */
function stand(p: Place) {
  const { items } = p.workout;
  if (p.item !== 'warm' && !items.some(i => i.id === p.item)) p.item = (items.find(pending) ?? items[0])?.id ?? 'warm';
  const i = items.find(o => o.id === p.item);
  if (!i) p.set = 0;
  else if (!i.sets[p.set] || (!p.ask && !p.hold)) p.set = nextSet(i);
}
/** This phone's plates are on the screens of all. */
export const kitHere = (plates: number[]) => ({ plates: [...plates], fewest: S.settings.fewest });
